import type { BridgeEvent, BridgeMethod, BridgeResponse, JsonObject } from "@fcast/bridge-types";
import type { ExtensionState, MediaCandidate, Receiver, Session } from "./model.js";
import { resolveDeliveryPath } from "./resolver.js";
import { reduce, reduceBridgeEvent } from "./state.js";

export interface PopupSnapshot {
  receivers: Receiver[];
  candidates: MediaCandidate[];
  sessions: Session[];
  error?: string;
}

type PopupCommand =
  | { type: "trust"; receiverId: string; fingerprint: string }
  | { type: "cast"; receiverId: string; candidateId: string; url: string }
  | { type: "castOnce"; receiverId: string; host: string; port: number; candidateId: string; url: string }
  | { type: "control"; sessionId: string; action: string };

interface Port<Incoming, Outgoing> {
  name: string;
  sender?: { url?: string; tab?: unknown };
  onMessage: { addListener(listener: (message: Incoming) => void): void };
  onDisconnect: { addListener(listener: () => void): void };
  postMessage(message: Outgoing): void;
}

export interface PopupBrowser {
  runtime: { connect(options: { name: string }): Port<PopupSnapshot, PopupCommand> };
  permissions: { request(permissions: { origins: string[] }): Promise<boolean> };
}

export interface BackgroundRuntime {
  getURL(path: string): string;
  onConnect: { addListener(listener: (port: Port<PopupCommand, PopupSnapshot>) => void): void };
}

interface Adapter {
  state: { current: ExtensionState };
  bridgeCall(method: BridgeMethod, params: JsonObject): Promise<BridgeResponse>;
  injectDetector(tabId: number): Promise<void>;
  acquireCredentialLease(tabId: number, receiverId: string, url: string): Promise<string | undefined>;
  subscribeBridgeEvents(listener: (event: BridgeEvent) => void): () => void;
}

export function isUnverifiedV3(receiver: Receiver): boolean {
  return receiver.protocolVersion === 3 && !receiver.trusted && !receiver.fingerprint
    && receiver.connectionState !== "mismatch";
}

export function canCastOnce(candidate: MediaCandidate): boolean {
  if (!candidate.url || candidate.encrypted || candidate.requiresCredentials
    || !["direct-url", "hls", "dash"].includes(candidate.kind)) return false;
  try {
    const url = new URL(candidate.url);
    const host = url.hostname.replace(/\.$/, "");
    return url.protocol === "https:" && !url.username && !url.password && !/[?#]/.test(url.href)
      && host.includes(".") && !host.endsWith(".local") && !/^[\d.]+$/.test(host);
  } catch {
    return false;
  }
}

// Only the background owns the native port: closing the popup must not end playback.
export function registerPopup(runtime: BackgroundRuntime, activeTab: () => Promise<number | undefined>, adapter: Adapter) {
  const { state, bridgeCall } = adapter;
  const listeners = new Set<() => void>();
  const publish = () => { for (const listener of listeners) listener(); };
  const commands = new Map<string, Promise<void>>();
  const loading = new Map<string, BridgeEvent[]>();
  adapter.subscribeBridgeEvents(event => {
    // The receiver can report playback before the companion returns its session ID.
    const data = event.data;
    if (event.event.startsWith("session.") && data && typeof data === "object" && !Array.isArray(data)
      && typeof data.receiverId === "string") {
      const events = loading.get(data.receiverId);
      if (events) {
        events.push(event);
        return;
      }
    }
    publish();
  });

  async function call(method: BridgeMethod, params: JsonObject = {}) {
    const response = await bridgeCall(method, params);
    if (!response.ok) throw new Error(response.error?.message ?? `${method} failed`);
    return response.result;
  }

  async function listReceivers() {
    const list = await call("receiver.list");
    if (!Array.isArray(list)) throw new Error("Invalid receiver list");
    const receivers = Object.fromEntries((list as unknown as Receiver[]).map(receiver => [receiver.id, receiver]));
    state.current = { ...state.current, receivers };
  }

  async function closeSession(session: Session) {
    await call("session.close", { sessionId: session.id });
    state.current = reduce(state.current, { type: "session/remove", sessionId: session.id });
    if (!session.castOnce) await call("receiver.disconnect", { receiverId: session.receiverId });
  }

  async function act(command: PopupCommand, tabId: number | undefined) {
    if (command.type === "trust") {
      await call("receiver.trust", { receiverId: command.receiverId, fingerprint: command.fingerprint });
      await listReceivers();
      return;
    }
    if (command.type === "control") {
      const { sessionId, action } = command;
      const session = state.current.sessions[sessionId];
      if (!session) throw new Error("This session is no longer available");
      await call("session.control", { sessionId, action });
      if (action === "stop") await closeSession(session);
      return;
    }
    const { receiverId, candidateId, url } = command;
    const candidate = state.current.candidates[candidateId];
    if (tabId === undefined || candidate?.tabId !== tabId || candidate.url !== url || !url || candidate.encrypted) {
      throw new Error("This media is no longer available for casting");
    }
    const receiver = state.current.receivers[receiverId];
    if (command.type === "castOnce") {
      if (!receiver || !isUnverifiedV3(receiver) || command.host !== receiver.host || command.port !== receiver.port) {
        throw new Error("Receiver changed. Review its address again.");
      }
      if (!canCastOnce(candidate)) throw new Error("Cast once requires public HTTPS media without credentials");
    } else if (!receiver?.trusted) {
      throw new Error("Confirm the receiver fingerprint first");
    }
    const credentialLeaseId = command.type === "cast" && candidate.requiresCredentials
      ? await adapter.acquireCredentialLease(tabId, receiverId, url) : undefined;
    if (credentialLeaseId && (candidate.kind === "hls" || candidate.kind === "dash")) {
      await call("credentialLease.revoke", { credentialLeaseId });
      throw new Error("Authenticated adaptive streams are not supported");
    }
    const decision = resolveDeliveryPath({
      media: { ...candidate, requiresCredentials: Boolean(credentialLeaseId) },
      capabilities: { direct: true, fcompanion: true, elementCapture: false, tabMirroring: false },
    });
    if (!decision.path) throw new Error(decision.reason);
    const previous = Object.values(state.current.sessions).find(session => session.receiverId === receiverId);
    if (previous) await closeSession(previous);
    const defaultType = candidate.kind === "hls" ? "application/vnd.apple.mpegurl"
      : candidate.kind === "dash" ? "application/dash+xml" : "";
    if (command.type === "cast") await call("receiver.connect", { receiverId });
    const events: BridgeEvent[] = [];
    loading.set(receiverId, events);
    try {
      const result = command.type === "castOnce"
        ? await call("session.castOnce", {
          receiverId, host: command.host, port: command.port, url,
          // Use only the detected kind, never the page's raw MIME parameters.
          ...(defaultType ? { contentType: defaultType } : {}),
        })
        : await call("session.load", {
          receiverId, url, title: candidate.title ?? "", contentType: candidate.mimeType || defaultType, mode: decision.path,
          ...(credentialLeaseId ? { credentialLeaseId } : {}),
        });
      if (!result || typeof result !== "object" || Array.isArray(result) || typeof result.sessionId !== "string") {
        throw new Error("Companion did not return a session ID");
      }
      state.current = reduce(state.current, { type: "session/upsert", session: {
        id: result.sessionId, receiverId, candidateId, state: "loading", mode: decision.path,
        castOnce: command.type === "castOnce",
        revision: 0, positionMs: 0, volume: 1, speed: 1, tracks: [],
      } });
      for (const event of events) state.current = reduceBridgeEvent(state.current, event);
    } finally {
      loading.delete(receiverId);
    }
  }

  runtime.onConnect.addListener(port => {
    if (port.name !== "popup" || port.sender?.tab || port.sender?.url !== runtime.getURL("popup.html")) return;
    let tabId: number | undefined;
    let error: string | undefined;
    const send = () => port.postMessage({
      receivers: Object.values(state.current.receivers),
      candidates: Object.values(state.current.candidates).filter(candidate => candidate.tabId === tabId),
      sessions: Object.values(state.current.sessions),
      error: error ?? state.current.lastError,
    });
    listeners.add(send);
    port.onDisconnect.addListener(() => listeners.delete(send));
    const run = async (operation: () => Promise<void>) => {
      error = undefined;
      try { await operation(); }
      catch (cause) { error = cause instanceof Error ? cause.message : String(cause); }
      publish();
    };
    port.onMessage.addListener(command => {
      const receiverId = command.type === "control"
        ? state.current.sessions[command.sessionId]?.receiverId : command.receiverId;
      if (!receiverId) return void run(() => act(command, tabId));
      // Share the queue across popup lifetimes, but never block another receiver.
      const previous = commands.get(receiverId);
      const next = run(async () => {
        if (previous) await previous;
        await act(command, tabId);
      });
      commands.set(receiverId, next);
      void next.finally(() => {
        if (commands.get(receiverId) === next) commands.delete(receiverId);
      });
    });
    void run(async () => {
      tabId = await activeTab();
      if (tabId !== undefined) {
        try { await adapter.injectDetector(tabId); }
        catch { error = "Cannot inspect this tab. Open a web page with audio or video."; }
      }
      await call("discovery.start");
      await listReceivers();
    });
  });
  return publish;
}

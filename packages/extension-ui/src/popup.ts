import {
  canCastOnce, isUnverifiedV3, permissionExplanation,
  type DeliveryPath, type MediaCandidate, type PopupBrowser, type Receiver, type Session,
} from "@fcast/extension-core";

export interface PopupActions {
  trustReceiver?: (receiver: Receiver, fingerprint: string) => void;
  castCandidate?: (candidate: MediaCandidate, receiver: Receiver, path?: DeliveryPath) => void;
  castOnce?: (candidate: MediaCandidate, receiver: Receiver) => void;
  controlSession?: (session: Session, action: string, value?: number) => void;
}

export function mountPopup(root: HTMLElement, browser: PopupBrowser): void {
  root.style.width = "340px";
  root.style.overflowWrap = "anywhere";
  const port = browser.runtime.connect({ name: "popup" });
  const showError = (message: string) => {
    const status = root.querySelector('[role="status"]');
    if (status) status.textContent = message;
  };
  renderPopup(root, []);
  port.onDisconnect.addListener(() => showError("Sender disconnected. Reopen this popup."));
  port.onMessage.addListener(({ receivers, candidates, sessions, error }) => {
    renderPopup(root, receivers, candidates, sessions, {
      trustReceiver: (receiver, fingerprint) => port.postMessage({ type: "trust", receiverId: receiver.id, fingerprint }),
      castOnce: (candidate, receiver) => {
        if (candidate.url) port.postMessage({
          type: "castOnce", receiverId: receiver.id, host: receiver.host, port: receiver.port,
          candidateId: candidate.id, url: candidate.url,
        });
      },
      castCandidate: async (candidate, receiver) => {
        const { url } = candidate;
        if (!url || candidate.encrypted) return;
        if (candidate.requiresCredentials) {
          const origin = new URL(url).origin;
          if (!await browser.permissions.request({ origins: [`${origin}/*`] })) {
            showError(`Permission denied for ${origin}`);
            return;
          }
        }
        port.postMessage({ type: "cast", receiverId: receiver.id, candidateId: candidate.id, url });
      },
      controlSession: (session, action) => port.postMessage({ type: "control", sessionId: session.id, action }),
    });
    if (error) showError(error);
  });
}

export function renderPopup(
  root: HTMLElement,
  receivers: readonly Receiver[],
  candidates: readonly MediaCandidate[] = [],
  sessions: readonly Session[] = [],
  actions: PopupActions = {},
): void {
  // Keep the review open across playback updates, but not a URL or endpoint change.
  const reviewing = root.querySelector<HTMLDetailsElement>("details[open]")?.dataset.review;
  root.replaceChildren();
  const heading = document.createElement("h1");
  heading.textContent = "FCast Sender";
  root.append(heading);
  const explanation = document.createElement("p");
  explanation.textContent = permissionExplanation();
  root.append(explanation);

  const status = document.createElement("p");
  status.setAttribute("role", "status");
  status.textContent = receivers.length === 0 ? "Searching for receivers…"
    : `${receivers.length} receiver${receivers.length === 1 ? "" : "s"} available`;
  root.append(status);

  const receiverList = document.createElement("ul");
  receiverList.setAttribute("aria-label", "Receivers");
  const hasV3 = receivers.some(isUnverifiedV3);
  const eligible = hasV3 ? candidates.filter(canCastOnce) : [];
  for (const receiver of receivers) {
    const item = document.createElement("li");
    if (isUnverifiedV3(receiver)) {
      const name = document.createElement("strong");
      item.style.marginBlock = "1em";
      name.textContent = `${receiver.name.replace(/\._fcast\._tcp\.local\.?$/i, "")} · FCast v3 (unverified)`;
      item.append(name);
      if (!eligible.length) {
        const hint = document.createElement("p");
        hint.textContent = "Requires public HTTPS media without credentials, query strings or fragments.";
        item.append(hint);
      }
      for (const candidate of eligible) {
        const review = document.createElement("details");
        review.name = "castOnce";
        review.dataset.review = JSON.stringify([receiver.id, receiver.host, receiver.port, candidate.id, candidate.url]);
        review.open = review.dataset.review === reviewing;
        const summary = document.createElement("summary");
        summary.style.cursor = "pointer";
        summary.style.paddingBlock = "0.5em";
        summary.textContent = `Review ${candidate.mediaKind} — ${candidate.title || candidate.url}`;
        const address = document.createElement("p");
        const host = receiver.host.includes(":") ? `[${receiver.host}]` : receiver.host;
        address.textContent = `Send to ${host}:${receiver.port}`;
        const url = document.createElement("code");
        url.textContent = candidate.url ?? "";
        const warning = document.createElement("p");
        warning.textContent = "The URL and controls are unencrypted. Anyone on this network could impersonate the receiver. Only send public links. Trust is not saved.";
        const confirm = document.createElement("button");
        confirm.type = "button";
        confirm.textContent = "Cast once";
        confirm.addEventListener("click", () => {
          review.open = false;
          actions.castOnce?.(candidate, receiver);
        });
        review.append(summary, address, url, warning, confirm);
        item.append(review);
      }
      receiverList.append(item);
      continue;
    }
    if (!receiver.trusted) {
      const name = document.createElement("p");
      name.textContent = `${receiver.name} (needs trust)`;
      item.append(name);

      const fingerprint = document.createElement("p");
      const discoveredFingerprint = receiver.fingerprint;
      if (discoveredFingerprint) {
        const value = document.createElement("code");
        value.textContent = discoveredFingerprint;
        fingerprint.append("Fingerprint: ", value);

        const trustButton = document.createElement("button");
        trustButton.type = "button";
        trustButton.textContent = `Confirm fingerprint and trust ${receiver.name}`;
        trustButton.disabled = receiver.connectionState === "mismatch";
        trustButton.addEventListener("click", () => actions.trustReceiver?.(receiver, discoveredFingerprint));
        item.append(fingerprint, trustButton);
      } else {
        fingerprint.textContent = "No fingerprint advertised. Use an FCast v4 receiver with TLS enabled.";
        item.append(fingerprint);
      }
      receiverList.append(item);
      continue;
    }

    const button = document.createElement("button");
    button.type = "button";
    button.dataset.receiverId = receiver.id;
    button.textContent = receiver.name;
    button.disabled = receiver.connectionState === "mismatch" || !candidates[0]?.url || candidates[0].encrypted;
    button.addEventListener("click", () => {
      if (candidates[0]) actions.castCandidate?.(candidates[0], receiver);
    });
    item.append(button);
    receiverList.append(item);
  }
  root.append(receiverList);

  const trusted = receivers.find(entry => entry.trusted && entry.connectionState !== "mismatch");
  if (candidates.length > 0 && (trusted || !hasV3)) {
    const candidatesHeading = document.createElement("h2");
    candidatesHeading.textContent = "Media on this tab";
    root.append(candidatesHeading);
    const candidateList = document.createElement("ul");
    candidateList.setAttribute("aria-label", "Detected media");
    for (const candidate of candidates) {
      const item = document.createElement("li");
      const button = document.createElement("button");
      button.type = "button";
      let credentialOrigin = "";
      if (candidate.requiresCredentials && candidate.url) {
        try {
          credentialOrigin = ` — credentials requested for ${new URL(candidate.url).origin}`;
        } catch {
          credentialOrigin = " — credentials required";
        }
      }
      button.textContent = `${candidate.title || candidate.mediaKind} — ${candidate.kind}${credentialOrigin}`;
      button.title = candidate.rankingExplanation.join("; ");
      button.disabled = !trusted || !candidate.url || candidate.encrypted;
      button.addEventListener("click", () => {
        if (trusted) actions.castCandidate?.(candidate, trusted);
      });
      item.append(button);
      candidateList.append(item);
    }
    root.append(candidateList);
  }

  for (const session of sessions) {
    const sessionSection = document.createElement("section");
    sessionSection.setAttribute("aria-label", `Session ${session.id}`);
    const sessionStatus = document.createElement("p");
    sessionStatus.textContent = `${session.castOnce ? "FCast v3 · " : ""}${session.state} · ${Math.round(session.positionMs / 1000)}s`;
    sessionSection.append(sessionStatus);
    for (const [action, text] of [["play", "Play"], ["pause", "Pause"], ["stop", "Stop"]] as const) {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = text;
      button.addEventListener("click", () => actions.controlSession?.(session, action));
      sessionSection.append(button);
    }
    root.append(sessionSection);
  }
}

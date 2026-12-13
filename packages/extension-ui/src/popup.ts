import { permissionExplanation, type DeliveryPath, type MediaCandidate, type PopupBrowser, type Receiver, type Session } from "@fcast/extension-core";

export interface PopupActions {
  trustReceiver?: (receiver: Receiver, fingerprint: string) => void;
  castCandidate?: (candidate: MediaCandidate, receiver: Receiver, path?: DeliveryPath) => void;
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
  root.replaceChildren();
  const heading = document.createElement("h1");
  heading.textContent = "FCast Sender";
  root.append(heading);
  const explanation = document.createElement("p");
  explanation.textContent = permissionExplanation();
  root.append(explanation);

  const status = document.createElement("p");
  status.setAttribute("role", "status");
  status.textContent = receivers.length === 0 ? "Searching for receivers…" : `${receivers.length} receiver(s) available`;
  root.append(status);

  const receiverList = document.createElement("ul");
  receiverList.setAttribute("aria-label", "Receivers");
  for (const receiver of receivers) {
    const item = document.createElement("li");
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

  if (candidates.length > 0) {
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
      const receiver = receivers.find(entry => entry.trusted && entry.connectionState !== "mismatch");
      button.disabled = !receiver || !candidate.url || candidate.encrypted;
      button.addEventListener("click", () => {
        if (receiver) actions.castCandidate?.(candidate, receiver);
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
    sessionStatus.textContent = `${session.state} · ${Math.round(session.positionMs / 1000)}s`;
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

import assert from "node:assert/strict";
import { test } from "node:test";
import { setImmediate } from "node:timers/promises";
import { initialState, reduceBridgeEvent, registerPopup } from "../packages/extension-core/dist/index.js";

const cast = { type: "cast", receiverId: "tv", candidateId: "video", url: "https://example.org/video.mp4" };

async function openPopup(load) {
  const state = { current: { ...initialState, candidates: {
    video: { id: "video", kind: "direct-url", tabId: 1, url: cast.url },
  } } };
  let connect, send, notify, snapshot;
  const closed = [];
  registerPopup({
    getURL: path => `chrome-extension://test/${path}`,
    onConnect: { addListener(listener) { connect = listener; } },
  }, async () => 1, {
    state,
    async injectDetector() {},
    subscribeBridgeEvents(listener) { notify = listener; },
    async bridgeCall(method, params) {
      if (method === "receiver.list") return { ok: true, result: [{ id: "tv", trusted: true }] };
      if (method === "session.close") closed.push(params.sessionId);
      if (method === "session.load") return load(emit);
      return { ok: true };
    },
  });
  function emit(event, data) {
    const message = { v: 1, event, data: { receiverId: "tv", ...data } };
    state.current = reduceBridgeEvent(state.current, message);
    notify(message);
  }
  connect({
    name: "popup", sender: { url: "chrome-extension://test/popup.html" },
    onMessage: { addListener(listener) { send = listener; } },
    onDisconnect: { addListener() {} },
    postMessage(message) { snapshot = message; },
  });
  await setImmediate();
  return { send, closed, emit, get snapshot() { return snapshot; } };
}

test("back-to-back casts replace the first session and controls follow the second", async () => {
  let id = 0;
  const popup = await openPopup(() => ({ ok: true, result: { sessionId: String(++id) } }));
  popup.send(cast);
  popup.send(cast);
  await setImmediate();
  popup.emit("session.progress", { positionMs: 1200 });
  assert.deepEqual(popup.closed, ["1"]);
  assert.deepEqual(popup.snapshot.sessions.map(s => [s.id, s.positionMs]), [["2", 1200]]);
  popup.send({ type: "control", sessionId: "2", action: "stop" });
  await setImmediate();
  assert.deepEqual(popup.snapshot.sessions, []);
});

test("only events from the successful load reach the new session", async () => {
  let attempt = 0;
  const popup = await openPopup(emit => {
    if (++attempt === 1) {
      emit("session.speed", { speed: 2 });
      return { ok: false, error: { message: "load failed" } };
    }
    emit("session.state", { state: "playing" });
    emit("session.progress", { durationMs: 12345 });
    return { ok: true, result: { sessionId: "second" } };
  });
  popup.send(cast);
  await setImmediate();
  assert.equal(popup.snapshot.error, "load failed");
  popup.send(cast);
  await setImmediate();
  popup.emit("session.progress", { positionMs: 5000 });
  const [session] = popup.snapshot.sessions;
  assert.equal(session.speed, 1);
  assert.equal(session.state, "playing");
  assert.equal(session.durationMs, 12345);
  assert.equal(session.positionMs, 5000);
});

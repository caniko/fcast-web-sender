import assert from "node:assert/strict";
import { test } from "node:test";
import { setImmediate } from "node:timers/promises";
import { classifySource, initialState, reduceBridgeEvent, registerPopup } from "../packages/extension-core/dist/index.js";

const cast = { type: "cast", receiverId: "tv", candidateId: "video", url: "https://example.org/video.mp4" };

async function openPopup(load, receiver = { id: "tv", trusted: true }, media = {}) {
  const state = { current: { ...initialState, candidates: {
    video: { id: "video", kind: "direct-url", tabId: 1, url: cast.url, ...media },
  } } };
  let connect, send, notify, snapshot;
  const closed = [];
  const calls = [];
  registerPopup({
    getURL: path => `chrome-extension://test/${path}`,
    onConnect: { addListener(listener) { connect = listener; } },
  }, async () => 1, {
    state,
    async injectDetector() {},
    subscribeBridgeEvents(listener) { notify = listener; },
    async bridgeCall(method, params) {
      calls.push([method, params]);
      if (method === "receiver.list") return { ok: true, result: [receiver] };
      if (method === "session.close") closed.push(params.sessionId);
      if (method === "session.load" || method === "session.castOnce") return load(emit);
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
  return { send, closed, calls, emit, get snapshot() { return snapshot; } };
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

const v3 = { id: "tv", trusted: false, host: "192.168.1.10", port: 46899, protocolVersion: 3 };
const once = { ...cast, type: "castOnce", host: v3.host, port: v3.port };

test("v3 sends just the confirmed address and public URL, never grants trust", async () => {
  const popup = await openPopup(emit => {
    emit("session.state", { state: "playing" });
    return { ok: true, result: { sessionId: "once" } };
  }, v3, { title: "Private page", mimeType: "video/mp4; private" });
  popup.send(once);
  await setImmediate();
  assert.deepEqual(popup.calls.slice(2), [["session.castOnce", {
    receiverId: "tv", host: v3.host, port: v3.port, url: cast.url,
  }]]);
  assert.equal(popup.snapshot.sessions[0].state, "playing");
  popup.send({ type: "control", sessionId: "once", action: "stop" });
  await setImmediate();
  assert.deepEqual(popup.closed, ["once"]);
  popup.send(cast);
  await setImmediate();
  assert.match(popup.snapshot.error, /fingerprint/);
  assert.deepEqual(popup.snapshot.sessions, []);
});

test("v3 preserves adaptive types on extensionless URLs without forwarding MIME parameters", async () => {
  const url = "https://cdn.example.org/live";
  for (const [mimeType, contentType] of [
    ["application/x-mpegURL; private=secret", "application/vnd.apple.mpegurl"],
    ["application/dash+xml; charset=utf-8", "application/dash+xml"],
  ]) {
    const popup = await openPopup(() => ({ ok: true, result: { sessionId: "live" } }), v3, {
      url, mimeType, kind: classifySource(url, mimeType),
    });
    popup.send({ ...once, url });
    await setImmediate();
    assert.deepEqual(popup.calls.slice(2), [["session.castOnce", {
      receiverId: "tv", host: v3.host, port: v3.port, url, contentType,
    }]]);
  }
});

test("v3 rejects changed targets, protected media and downgrade attempts before connecting", async () => {
  for (const receiver of [{ ...v3, host: "192.168.1.11" }, { ...v3, port: 5000 },
    { ...v3, fingerprint: "pin" }, { ...v3, protocolVersion: 4 }, { ...v3, protocolVersion: undefined }]) {
    const popup = await openPopup(undefined, receiver);
    popup.send(once);
    await setImmediate();
    assert.match(popup.snapshot.error, /Receiver changed/);
    assert.deepEqual(popup.calls.slice(2), []);
  }
  for (const media of [{ encrypted: true }, { requiresCredentials: true }, { kind: "blob" },
    { url: "http://example.org/a" }, { url: "https://example.org/a?token=x" },
    { url: "https://example.org/a#key" }, { url: "https://u:p@example.org/a" },
    { url: "https://127.0.0.1/a" }, { url: "https://[::1]/a" }, { url: "https://tv.local/a" }]) {
    const popup = await openPopup(undefined, v3, media);
    popup.send({ ...once, url: media.url ?? once.url });
    await setImmediate();
    assert.match(popup.snapshot.error, /public HTTPS|no longer available/);
    assert.deepEqual(popup.calls.slice(2), []);
  }
});

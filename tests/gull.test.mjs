import test from "node:test";
import assert from "node:assert/strict";
import { gullApi, decide, candidates, brief } from "../src/gull.mjs";
const turn = { role: "assistant", id: "8", at: 1700000000000 };
const s = { id: "chat", status: "idle", queue: "waiting", turn };
const item = { profile: "work", s };
const preview = { task: "repair", reply: "diagnosed" };
const nonce = "a".repeat(32);
function fixture() {
  const messages = [
    { role: "user", text: "repair" },
    { role: "assistant", text: "diagnosed", timestamp: 1700000000, row_id: 8 },
  ];
  const row = {
    id: "rt",
    session_key: "chat",
    profile: "work",
    status: "idle",
  };
  const control = { goal: null, loop: null, heartbeat: null };
  const writes = [];
  const api = gullApi({
    resolve: async () => ({
      mode: "local",
      connectionId: "local",
      profile: "work",
      targetProfile: "work",
    }),
    persisted: async () => [{ id: "chat", source: "desktop" }],
    rpc: async (r, m, p) => {
      if (m === "session.transcript")
        return { session_id: "chat", rows: messages };
      if (m === "session.active_list") return { sessions: [row] };
      if (m === "session.control.read") return { control };
      writes.push(m);
      if (m === "command.dispatch") {
        assert.equal(p.name, "loop");
        assert.match(p.arg, /--times 6 --until/);
        control.loop = {
          prompt: p.arg.split(" --times")[0].slice(3),
          status: "active",
          times: 6,
        };
        return {};
      }
      if (m === "session.control") {
        assert.equal(p.action, "loop.stop");
        control.loop = null;
        return { control };
      }
      throw Error(m);
    },
  });
  return { api, row, control, writes, messages };
}
test("stay leaves waiting intact, no dismisses only this revision and undo restores", () => {
  const p = {
    name: "work",
    sessions: [s, { ...s, service: true }, { ...s, status: "waiting" }],
  };
  assert.equal(candidates([p], {}).length, 1);
  assert.deepEqual(decide({}, item, "stay", turn.at), {});
  const a = decide({}, item, "no", turn.at);
  assert.equal(Object.keys(a.dismissed).length, 1);
  assert.deepEqual(decide(a, item, "undo", turn.at).dismissed, {});
});
test("yes starts exactly one verified loop; never stop a replacement", async () => {
  const { api, control, writes } = fixture();
  const job = { ...item, nonce, preview };
  assert.equal((await api.start(job, () => {})).status, "active");
  await assert.rejects(api.start(job, () => {}));
  control.loop.prompt = "mine";
  await assert.rejects(api.stop(job));
  assert.deepEqual(writes, ["command.dispatch"]);
});
test("stop only this loop and confirm absence", async () => {
  const { api, writes } = fixture();
  const j = { ...item, nonce, preview };
  await api.start(j, () => {});
  await api.stop(j);
  assert.deepEqual(writes, ["command.dispatch", "session.control"]);
});
test("stale, busy, manual controls, other profiles and missing authority fail closed", async () => {
  for (const change of [
    (f) => (f.row.profile = "dev"),
    (f) => (f.row.status = "waiting"),
    (f) => (f.row.status = "working"),
    (f) => (f.control.goal = {}),
    (f) => (f.control.heartbeat = {}),
    (f) => f.messages[1].row_id++,
    (f) => (f.messages[1].text = "different"),
    (f) => f.messages.pop(),
  ]) {
    const f = fixture();
    const preview = await f.api.preview(item);
    change(f);
    await assert.rejects(f.api.start({ ...item, nonce, preview }, () => {}));
    assert.deepEqual(f.writes, []);
  }
});
test("brief distinguishes a request for analysis from an unfinished fix", () => {
  assert.equal(brief("найди ошибки", "Нашёл ошибки").choice, "stay");
  assert.equal(brief("Исправь ошибки", "Нужно исправить модуль").choice, "yes");
  assert.equal(brief("Исправь ошибки", "Нужен ваш доступ").choice, "stay");
});

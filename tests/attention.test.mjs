import test from "node:test";
import assert from "node:assert/strict";
import { requests, nextRequest, checkWaiting } from "../src/attention.mjs";
test("fast poll detects work finishing even if no clarify event was emitted", async () => {
  const profiles = [{ name: "a", sessions: [{ id: "one", status: "busy" }] }];
  const api = { waiting: async () => [], liveStates: async () => new Map() };
  assert.equal(await checkWaiting(api, profiles), true);
  api.liveStates = async () => new Map([["one", "busy"]]);
  assert.equal(await checkWaiting(api, profiles), false);
});
test("refresh if a short turn ended between two polls while awaiting admission", async () => {
  const s = { id: "a", status: "idle", turn: { role: "user", at: Date.now() } };
  assert.equal(
    await checkWaiting({ liveStates: async () => new Map() }, [
      { name: "x", sessions: [s] },
    ]),
    true,
  );
});
const reminder = {
  id: "recent",
  status: "idle",
  queue: "waiting",
  updated: 40,
};
const question = { id: "question", status: "waiting", updated: 30 };
const second = { id: "second", status: "waiting", updated: 20 };
const roster = [
  { name: "a", sessions: [reminder, { id: "running", status: "busy" }] },
  { name: "b", sessions: [question, second] },
];
test("eyes ignore ordinary replies, work, errors and stale profile failures", () => {
  assert.deepEqual(
    requests([
      roster[0],
      { failed: true, sessions: [question] },
      { sessions: [{ status: "error" }] },
    ]),
    [],
  );
});
test("navigate to a blocked chat, not last opened; cycle beyond the current prompt", () => {
  const rows = requests(roster);
  assert.equal(rows.length, 2);
  assert.equal(nextRequest(rows, "a", "recent").s.id, "question");
  assert.equal(nextRequest(rows, "b", "question").s.id, "second");
  assert.equal(nextRequest(rows, "a", "question").s.id, "question");
  assert.equal(nextRequest(rows.slice(0, 1), "b", "question").s.id, "question");
  assert.equal(nextRequest([], null, null), undefined);
});
test("fast check detects a background prompt and its resolution, scopes profiles", async () => {
  const calls = [];
  const api = {
    liveStates: async (p) => {
      calls.push(p);
      return p === "a"
        ? new Map([["recent", "waiting"]])
        : new Map([
            ["second", "waiting"],
            ["question", "waiting"],
          ]);
    },
  };
  assert.equal(await checkWaiting(api, roster), true);
  assert.deepEqual(calls, ["a", "b"]);
  api.liveStates = async (p) =>
    p === "b"
      ? new Map([
          ["second", "waiting"],
          ["question", "waiting"],
        ])
      : new Map([["running", "busy"]]);
  assert.equal(await checkWaiting(api, roster), false);
  api.liveStates = async () => new Map();
  assert.equal(await checkWaiting(api, roster), true);
});

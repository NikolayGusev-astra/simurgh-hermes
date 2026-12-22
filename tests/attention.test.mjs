import test from "node:test";
import assert from "node:assert/strict";
import { requests, nextRequest, checkWaiting } from "../src/attention.mjs";
const reminder = {
  id: "recent",
  status: "idle",
  queue: "waiting",
  updated: 40,
};
const question = { id: "question", status: "waiting", updated: 30 };
const second = { id: "second", status: "waiting", updated: 20 };
const roster = [
  { name: "a", sessions: [reminder, { status: "busy" }] },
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
    waiting: async (p) => {
      calls.push(p);
      return p === "a" ? ["recent"] : ["second", "question"];
    },
  };
  assert.equal(await checkWaiting(api, roster), true);
  assert.deepEqual(calls, ["a", "b"]);
  api.waiting = async (p) => (p === "b" ? ["second", "question"] : []);
  assert.equal(await checkWaiting(api, roster), false);
  api.waiting = async () => [];
  assert.equal(await checkWaiting(api, roster), true);
});

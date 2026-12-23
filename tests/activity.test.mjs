import test from "node:test";
import assert from "node:assert/strict";
import * as activity from "../src/activity.mjs";
test("events tagged for a different profile are not shown, even if runtime ids coincide", () => {
  const log = activity.createLog();
  log.push({
    ...event("tool.start", "a", { command: "git status" }),
    profile: "work",
  });
  assert.equal(log.get("r", "other"), undefined);
  assert.equal(log.get("r", "work").calls[0].detail, "git status");
  log.push({
    ...event("tool.start", "b", { command: "git diff" }),
    profile: "other",
  });
  assert.equal(log.get("r", "other").calls.length, 1);
  assert.equal(log.get("r", "work").calls.length, 1);
});
const event = (type, tool_id, args = {}, extra = {}) => ({
  type,
  session_id: "r",
  payload: { tool_id, name: "terminal", args, ...extra },
});
test("parallel operations, safe summaries, quiet time and interrupted turns", () => {
  const log = activity.createLog();
  const start = event("tool.start", "a", {
    command: "pytest tests/ui.py --token SECRET",
  });
  for (const source of [{ connectionId: "remote" }, { replayed: true }])
    log.push({ ...start, ...source }, 0);
  assert.equal(log.get("r"), undefined);
  log.push(start, 100);
  log.push(
    event(
      "tool.start",
      "b",
      { path: "/private/src/main.jsx" },
      { name: "read_file" },
    ),
    200,
  );
  log.push(
    event("tool.progress", "a", {}, { percent: 45, message: "SECRET" }),
    300,
  );
  const current = () => log.get("r");
  assert.equal(current().calls.length, 2);
  assert.equal(current().calls[0].percent, 45);
  assert.equal(current().calls[1].detail, "main.jsx");
  assert.equal(current().calls[0].detail, "pytest tests/ui.py");
  assert.equal(activity.quiet(current(), 180299), false);
  assert.equal(activity.quiet(current(), 180300), true);
  log.push(
    event("tool.complete", "b", {}, { result: { error: "SECRET" } }),
    500,
  );
  assert.equal(current().calls[1].state, "failed");
  assert.doesNotMatch(JSON.stringify(current()), /SECRET|private/);
  log.push(event("message.complete"), 600);
  assert.equal(current().calls[0].state, "interrupted");
  log.push({ type: "gateway.reconnecting" });
  assert.equal(current(), undefined);
});

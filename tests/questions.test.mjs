import { test } from "node:test";
import assert from "node:assert/strict";
import { questions, asked } from "../src/questions.mjs";
test("immediate pending signal without polling; clear only matching request", () => {
  const handlers = {};
  const store = questions(
    { onEvent: (k, f) => (handlers[k] = f), onDispose() {} },
    (v) => ({ get: () => v, set: (n) => (v = n) }),
    { state: { connectionId: { get: () => "local", listen() {} } } },
  );
  const send = (type, id, more = {}) =>
    handlers[type]({
      type,
      profile: "work",
      session_id: "r",
      payload: { prompt_id: id },
      ...more,
    });
  const waiting = (profile) =>
    asked(store.get(), profile, { id: "chat", runtimeId: "r" }, {});
  send("clarify.request", "a", { connectionId: "remote" });
  assert.equal(waiting("work"), false);
  send("clarify.request", "a");
  send("approval.request", "b");
  assert.equal(waiting("work"), true);
  assert.equal(waiting("dev"), false);
  send("clarify.settled", "a");
  assert.equal(waiting("work"), true);
  send("approval.settled", "b");
  assert.equal(waiting("work"), false);
  send("tool.start", null, { payload: { name: "clarify", tool_id: "t" } });
  assert.equal(waiting("work"), true);
  send("message.complete");
  assert.equal(waiting("work"), false);
});

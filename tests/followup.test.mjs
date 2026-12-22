import test from "node:test";
import assert from "node:assert/strict";
import { tracker, queue } from "../src/followup.mjs";
import { markReply, projectQueue, dueAt } from "../src/followup.mjs";
test("read applies to a single reply across reload; another profile or next reply stays visible", async () => {
  const s = { ...(await fixture().get(base)), id: "s", unread: true };
  const saved = JSON.parse(JSON.stringify(markReply({}, "work", s, base)));
  assert.equal(projectQueue(s, "work", saved, base).queue, "idle");
  assert.equal(projectQueue(s, "work", saved, base).unread, false);
  assert.equal(projectQueue(s, "home", saved, base).queue, "waiting");
  assert.equal(
    projectQueue(
      { ...s, turn: { ...s.turn, at: base + 1 } },
      "work",
      saved,
      base + 1,
    ).queue,
    "waiting",
  );
  assert.equal(
    projectQueue({ ...s, status: "waiting" }, "work", saved, base).queue,
    "waiting",
  );
  assert.equal(
    projectQueue({ ...s, status: "busy" }, "work", saved, base).queue,
    "busy",
  );
  assert.deepEqual(markReply(saved, "work", s, base, true), {});
});
test("explicit approvals cannot be dismissed; TTL and stale user messages expire on time", async () => {
  const s = { ...(await fixture().get(base)), id: "s" };
  assert.deepEqual(markReply({}, "p", { ...s, status: "waiting" }, base), {});
  assert.equal(dueAt(s), base + 48 * hour);
  assert.equal(queue(s, dueAt(s)), "idle");
  assert.equal(
    queue({ ...s, turn: { role: "user", at: base } }, base + hour),
    "idle",
  );
  assert.equal(queue({ ...s, status: "busy" }, base + 48 * hour), "busy");
  assert.deepEqual(markReply({}, "p", s, base + 48 * hour), {});
});
test("same timestamp, different row is a new reminder", () => {
  const s = {
    id: "same",
    status: "idle",
    turn: { role: "assistant", at: base, id: "a" },
  };
  const marks = markReply({}, "work", s, base);
  assert.equal(
    projectQueue({ ...s, turn: { ...s.turn, id: "b" } }, "work", marks, base)
      .queue,
    "waiting",
  );
});

const base = 1800000000000,
  hour = 3600000;
test("a stale response immediately after resume must not stick to the old read receipt", async () => {
  const { get, row, tail } = fixture();
  const s = { ...(await get(base)), id: "s" };
  const marks = markReply({}, "work", s, base);
  row.last_active += 30;
  row.transcript_revision++;
  row.message_count = 3;
  const stale = await get(base + 30000);
  assert.equal(
    projectQueue({ ...stale, id: "s" }, "work", marks, base + 30000).queue,
    "idle",
  );
  tail.push({
    role: "assistant",
    row_id: 3,
    text: "new reply",
    timestamp: base / 1000 + 30,
  });
  const fresh = await get(base + 34000);
  assert.equal(
    projectQueue({ ...fresh, id: "s" }, "work", marks, base + 34000).queue,
    "waiting",
  );
});
function fixture() {
  const cache = tracker();
  let calls = 0;
  let tail = [{ role: "assistant", text: "Ready", timestamp: base / 1000 }];
  let row = {
    id: "s",
    source: "local",
    last_active: base / 1000,
    transcript_revision: 1,
  };
  const get = async (now, profile = "x") => {
    let s = { status: "idle" };
    await cache(
      profile,
      [row],
      [s],
      async (id) => {
        calls++;
        return { session_id: id, reset: true, rows: tail };
      },
      now,
    );
    return s;
  };
  return { get, row, tail, count: () => calls };
}
test("opening and rereading do not reset expiry or cause another transcript read", async () => {
  const { get, row, count } = fixture();
  const s = await get(base);
  row.last_read_at = base / 1000 + 120;
  row.unread = false;
  assert.equal(queue(await get(base + 47 * hour), base + 47 * hour), "waiting");
  assert.equal(count(), 1);
  assert.equal(queue(s, base + 48 * hour), "idle");
  assert.equal(queue(await get(base + 49 * hour), base + 49 * hour), "idle");
  assert.deepEqual(Object.keys(s).sort(), ["status", "turn"]);
});
test("sent user turn moves to work, next answer starts a new TTL", async () => {
  const { get, tail, row } = fixture();
  await get(base);
  row.transcript_revision++;
  tail.push({ role: "user", text: "next", timestamp: base / 1000 + 50 });
  assert.equal(queue(await get(base + 51000), base + 51000), "busy");
  row.transcript_revision++;
  row.last_active += 60;
  tail.push({ role: "assistant", text: "again", timestamp: row.last_active });
  assert.equal(queue(await get(base + 61000), base + 48 * hour), "waiting");
});
test("live work, explicit prompts and errors outrank historical answers", async () => {
  const s = await fixture().get(base);
  for (const status of ["busy", "waiting", "error"])
    assert.equal(queue({ ...s, status }, base + 99 * hour), status);
  assert.equal(queue({ ...s, status: "busy" }, base), "busy");
});
test("exclude job runs, tool calls, errors, empty text and mismatched sessions", async () => {
  const { get, row, tail, count } = fixture();
  row.source = "cron";
  assert.equal(queue(await get(base), base), "idle");
  assert.equal(count(), 0);
  row.source = "local";
  for (const fields of [
    { role: "tool" },
    { display_kind: "failed_turn" },
    { text: " " },
    { tool_calls: [{}] },
  ]) {
    row.transcript_revision++;
    tail[0] = {
      role: "assistant",
      timestamp: base / 1000,
      text: "test",
      ...fields,
    };
    assert.equal(queue(await get(base), base), "idle");
  }
  const s = { status: "idle" };
  await tracker()(
    "x",
    [row],
    [s],
    async () => ({
      session_id: "other",
      rows: [{ role: "assistant", text: "no", timestamp: base / 1000 }],
    }),
    base,
  );
  assert.equal(queue(s, base), "idle");
});
test("cached role is profile-scoped, expires from reply not metadata update", async () => {
  let { get, row, tail } = fixture();
  await get(base);
  tail[0].role = "user";
  assert.equal(queue(await get(base, "y"), base), "busy");
  row.last_active += 3600;
  tail[0].role = "assistant";
  assert.equal(queue(await get(base + 48 * hour), base + 48 * hour), "idle");
});

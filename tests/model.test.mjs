import test from "node:test";
import assert from "node:assert/strict";
import {
  key,
  recentProfiles,
  recentSessions,
  locale,
  activity,
  buckets,
  destination,
  feathers,
} from "../src/model.mjs";
import { strings } from "../src/strings.mjs";
test("pins distinguish profile and session, even with separators", () =>
  assert.notEqual(key("a:b", "c"), key("a", "b:c")));
test("same project labels, missing projects and unassigned chats stay distinct", () => {
  const rows = buckets(
    {
      projects: [
        { id: "p", name: "X" },
        { id: "q", name: "X" },
      ],
      sessions: [{ projectId: "p" }, { projectId: null }, { projectId: 0 }],
    },
    "None",
  );
  assert.deepEqual(
    rows.map((x) => x.items.length),
    [1, 0, 1, 1],
  );
  assert.equal(rows.at(-1).unknown, true);
});
test("latest activity sorts profiles, projects and chats without mutating SDK rows", () => {
  const input = [
    { name: "a", sessions: [{ id: "a", updated: 40 }] },
    { name: "b", sessions: [] },
    {
      name: "z",
      projects: [{ id: "x" }, { id: "y" }, { id: "empty" }],
      sessions: [
        { projectId: "x", id: "old", updated: 1 },
        { projectId: "y", id: "new", updated: 50 },
        { projectId: "y", id: "middle", updated: 35 },
      ],
    },
  ];
  const result = recentProfiles(input);
  assert.deepEqual(
    result.map((p) => p.name),
    ["z", "a", "b"],
  );
  assert.deepEqual(
    result[0].sessions.map((s) => s.id),
    ["new", "middle", "old"],
  );
  assert.deepEqual(
    buckets(result[0], "none").map((f) => f.id),
    ["y", "x", "empty", null],
  );
  assert.deepEqual(
    recentSessions(result).map((x) => x.s.id),
    ["new", "a", "middle", "old"],
  );
  assert.equal(input[2].sessions[0].id, "old");
  assert.equal(input[0].name, "a");
});
test("ties are stable; unknown dates and empty lists do not outrank recent activity", () => {
  const input = [
    { name: "a", sessions: [] },
    { name: "b", sessions: [{ updated: "42" }] },
    { name: "c", sessions: [{ updated: 42 }] },
    { name: "d", sessions: [{ updated: "bad" }] },
  ];
  assert.deepEqual(
    recentProfiles(input).map((p) => p.name),
    ["b", "c", "a", "d"],
  );
  input[2].sessions.push({ updated: 51 });
  assert.equal(recentProfiles(input)[0].name, "c");
});
test("waits outrank active work", () =>
  assert.equal(
    activity([{ status: "busy" }, { status: "waiting" }]),
    "waiting",
  ));
test("last chat falls back only to a known session", () => {
  const p = { sessions: [{ id: "x" }, { id: "y" }] };
  assert.equal(destination(p, "y").id, "y");
  assert.equal(destination(p, "gone").id, "x");
  assert.equal(destination({ sessions: [] }, "z"), undefined);
});
test("locale preference, Hermes, system, English", () => {
  assert.equal(locale("ar", "en", "fa"), "ar");
  assert.equal(locale("auto", "ru-RU", "en"), "ru");
  assert.equal(locale("auto", null, "fa_IR"), "fa");
  assert.equal(locale(null, null, "de"), "en");
  for (const t of Object.values(strings)) {
    assert.deepEqual(Object.keys(t), Object.keys(strings.en));
    assert.ok(Object.values(t).every(Boolean));
  }
});
test("two mirrored sets of fifteen feathers", () =>
  assert.equal(new Set(feathers).size, 15));

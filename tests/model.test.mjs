import test from "node:test";
import assert from "node:assert/strict";
import {
  key,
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

import test from "node:test";
import assert from "node:assert/strict";
import { sessionText, matchesSession } from "../src/identity.mjs";
const id = "20261221_013452_aBcD87",
  p = "lab";
test("raw copy preserves the exact stored ID", () =>
  assert.equal(sessionText(p, id, false), id));
test("profile-aware reference is unambiguous and searchable", () => {
  const ref = sessionText(p, id, true);
  assert.equal(ref, "@session:lab/" + id);
  assert.ok(matchesSession(p, { id }, "", ref));
  assert.ok(!matchesSession("other", { id }, "", ref));
  assert.ok(!matchesSession(p, { id: id + "more" }, "", ref));
});
test("quoted reference handles spaces, partial ID and normal search still work", () => {
  const ref = sessionText("Team X", id, true);
  assert.equal(ref, '@session:"Team X/' + id + '"');
  assert.ok(matchesSession("Team X", { id }, "", ref));
  for (const q of [" aBcD87 ", "Project", "lab", "reading list"])
    assert.ok(matchesSession(p, { id, title: "Reading List" }, "Project", q));
});

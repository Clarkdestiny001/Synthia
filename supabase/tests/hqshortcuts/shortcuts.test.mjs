import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const { findHqShortcuts, shortcutLabel } = await import(process.env.HQS_BUNDLE);
const root = process.env.HQS_ROOT;

const CASE = "865f0890-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const REPORT = "1a2b3c4d-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const known = { caseIds: [CASE], reportIds: [REPORT] };

test("1. a real case reference becomes an Open case button", () => {
  const out = findHqShortcuts("Case 865F0890 is dismissed, so it is history.", known);
  assert.deepEqual(out, [{ kind: "case", id: CASE, reference: "865F0890" }]);
  assert.equal(shortcutLabel(out[0]), "Open case 865F0890");
});

test("2. a real report reference becomes an Open report button, in any letter case", () => {
  const out = findHqShortcuts("Look at report 1a2b3c4d first.", known);
  assert.deepEqual(out, [{ kind: "report", id: REPORT, reference: "1A2B3C4D" }]);
});

test("3. a reference that matches nothing loaded makes no button", () => {
  assert.deepEqual(findHqShortcuts("Case DEADBEEF and the number 20270102 are not real here.", known), []);
});

test("4. the same reference twice makes one button, and there are at most four reference buttons", () => {
  assert.equal(findHqShortcuts("865F0890 then 865F0890 again", known).length, 1);
  const many = Array.from({ length: 8 }, (_, i) => `${i}abcdef0-0000-4000-8000-000000000000`);
  const text = many.map((id) => id.slice(0, 8)).join(" ");
  assert.equal(findHqShortcuts(text, { caseIds: many, reportIds: [] }).length, 4);
});

test("5. talk about retiring or removing a character offers Open Characters, and ordinary text does not", () => {
  assert.deepEqual(findHqShortcuts("You could retire that character.", known), [{ kind: "characters" }]);
  assert.deepEqual(findHqShortcuts("Use the removal tool to remove the picture.", known), [{ kind: "characters" }]);
  assert.deepEqual(findHqShortcuts("Usage is quiet today and nothing is waiting.", known), []);
  assert.equal(shortcutLabel({ kind: "characters" }), "Open Characters");
});

test("6. the shortcut code only navigates: no database, no network, no actions, no dashes", () => {
  const helper = fs.readFileSync(path.join(root, "src/admin/hqShortcuts.ts"), "utf8");
  assert.ok(!/supabase|fetch\(|rpc\(|retire|hqRepository/.test(helper.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "").replace(/retire\[ds\]\?\|retiring/, "")));
  const view = fs.readFileSync(path.join(root, "src/admin/HqView.tsx"), "utf8");
  const block = view.slice(view.indexOf("function Shortcuts"), view.indexOf("const BASIS_TONE"));
  assert.ok(block.includes("navigation.onOpenCase") && !/hqRepository|supabase/.test(block));
  for (const text of [helper, block]) assert.ok(!/[\u2013\u2014]/.test(text));
});

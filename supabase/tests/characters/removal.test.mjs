import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const m = await import(process.env.CH_BUNDLE);
const root = process.env.CH_ROOT;
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");
const { canEditCharacter, removeCharacterPicture, retireCharacter, removalErrorCode, listOwnCharacters, listDiscoverCharacters, getCharacter, adminListCharacters, adminRemovePicture, adminRetireCharacter } = m;

const OWNER = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const CID = "33333333-3333-4333-8333-333333333333";
const UPLOAD = `https://db.test/storage/v1/object/public/character-avatars/${OWNER}/${CID}-1700000000000.webp`;

const row = (over = {}) => ({
  id: CID, owner_id: OWNER, is_system: false, name: "Mira", avatar_url: null, visibility: "private", traits: ["kind"], speaking_style: null,
  temperament: null, backstory: null, behavioral_rules: [], created_at: "2027-01-01T00:00:00Z", updated_at: "2027-01-01T00:00:00Z", ...over,
});
const preview = (over = {}) => ({ id: CID, name: "Mira", ownerId: OWNER, isSystem: false, visibility: "private", hue: 1, motif: "spark", tagline: "", tag: "", avatarUrl: UPLOAD, ...over });

/** A stand in for Supabase. `rpc` maps a function name to what it answers, `failStorage` makes file deletes fail. */
function world({ rpc = {}, rows = {}, failStorage = false } = {}) {
  const calls = [];
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input);
    const method = (init.method ?? "GET").toUpperCase();
    const body = init.body ? JSON.parse(String(init.body)) : null;
    calls.push({ url, method, body });
    const ok = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });
    const fn = url.match(/\/rest\/v1\/rpc\/([a-z_]+)/)?.[1];
    if (fn) {
      const answer = rpc[fn];
      if (answer instanceof Error) return ok({ code: "P0001", message: answer.message, details: null, hint: null }, 400);
      return ok(answer ?? {});
    }
    if (url.includes("/storage/v1/object/character-avatars")) return failStorage ? ok({ message: "boom" }, 500) : ok([{ name: "x" }]);
    if (url.includes("/rest/v1/characters")) {
      // A lookup by id (maybeSingle) is answered with a list of zero or one row.
      if (/[?&]id=eq\./.test(url)) return ok(rows.one ? [rows.one] : []);
      return ok(rows.list ?? []);
    }
    return ok({});
  };
  return calls;
}
const rpcCalls = (calls, name) => calls.filter((c) => c.url.includes(`/rpc/${name}`));
const storageCalls = (calls) => calls.filter((c) => c.url.includes("/storage/v1/object/character-avatars"));

test("1. only the creator of a live character can edit or remove it", () => {
  assert.equal(canEditCharacter(OWNER, preview()), true);
  assert.equal(canEditCharacter(OTHER, preview()), false);
  assert.equal(canEditCharacter(undefined, preview()), false);
  assert.equal(canEditCharacter(OWNER, preview({ isSystem: true })), false);
  assert.equal(canEditCharacter(OWNER, preview({ retiredAt: "2027-01-01T00:00:00Z" })), false, "a removed character cannot be edited");
});

test("2. removing a picture asks the server, then deletes the stored file only when the server says it is safe", async () => {
  const calls = world({ rpc: { remove_character_picture: { ok: true, changed: true, file_path: `${OWNER}/${CID}-1700000000000.webp`, file_left_for_cleanup: false } }, rows: { one: row({ avatar_url: null }) } });
  const updated = await removeCharacterPicture(OWNER, preview());
  assert.equal(updated.avatarUrl, undefined, "the character now shows drawn art");
  assert.equal(updated.name, "Mira");
  assert.equal(rpcCalls(calls, "remove_character_picture").length, 1);
  assert.deepEqual(rpcCalls(calls, "remove_character_picture")[0].body, { p_character_id: CID, p_reason: null });
  const files = storageCalls(calls);
  assert.equal(files.length, 1);
  assert.deepEqual(files[0].body.prefixes, [`${OWNER}/${CID}-1700000000000.webp`]);
});

test("3. a shared library picture is detached and its file is never touched", async () => {
  const calls = world({ rpc: { remove_character_picture: { ok: true, changed: true, file_path: null, file_left_for_cleanup: false } }, rows: { one: row() } });
  const updated = await removeCharacterPicture(OWNER, preview({ avatarUrl: "/avatars/avatar-02.webp" }));
  assert.equal(updated.avatarUrl, undefined);
  assert.equal(storageCalls(calls).length, 0, "no storage call at all");
});

test("4. a file shared with another character is left for cleanup, so nothing is deleted", async () => {
  const calls = world({ rpc: { remove_character_picture: { ok: true, changed: true, file_path: null, file_left_for_cleanup: true } }, rows: { one: row() } });
  await removeCharacterPicture(OWNER, preview());
  assert.equal(storageCalls(calls).length, 0);
});

test("5. if deleting the stored file fails, the character is still fine and the error is not shown", async () => {
  const calls = world({ rpc: { remove_character_picture: { ok: true, changed: true, file_path: `${OWNER}/${CID}-1.webp` } }, rows: { one: row() }, failStorage: true });
  const updated = await removeCharacterPicture(OWNER, preview());
  assert.equal(updated.id, CID);
  assert.equal(updated.avatarUrl, undefined);
  assert.equal(storageCalls(calls).length, 1);
});

test("6. a file path outside the person's own folder is never deleted, even if the server sent one", async () => {
  const calls = world({ rpc: { remove_character_picture: { ok: true, changed: true, file_path: `${OTHER}/x.webp` } }, rows: { one: row() } });
  await removeCharacterPicture(OWNER, preview());
  assert.equal(storageCalls(calls).length, 0);
});

test("7. someone who is not the creator is stopped before anything is sent", async () => {
  const calls = world();
  await assert.rejects(() => removeCharacterPicture(OTHER, preview()), /not_owner/);
  await assert.rejects(() => retireCharacter(OTHER, preview()), /not_owner/);
  await assert.rejects(() => retireCharacter(OWNER, preview({ retiredAt: "2027-01-01T00:00:00Z" })), /not_owner/);
  assert.equal(calls.length, 0);
});

test("8. retiring sends only the character, a reason and the confirmation word, never an owner id", async () => {
  const calls = world({ rpc: { retire_character: { ok: true, changed: true, chats: 2, other_users_chats: 0, memories: 3, reports: 0 } }, rows: { one: row({ retired_at: "2027-01-01T10:00:00Z" }) } });
  const updated = await retireCharacter(OWNER, preview());
  assert.equal(updated.retiredAt, "2027-01-01T10:00:00Z");
  const sent = rpcCalls(calls, "retire_character");
  assert.equal(sent.length, 1);
  assert.deepEqual(Object.keys(sent[0].body).sort(), ["p_character_id", "p_confirm", "p_reason"]);
  assert.equal(sent[0].body.p_confirm, "RETIRE");
  assert.ok(!JSON.stringify(sent[0].body).includes(OWNER));
});

test("9. the server's refusals are read as plain codes, and the character is left alone", async () => {
  world({ rpc: { retire_character: new Error("has_other_chats") } });
  await assert.rejects(() => retireCharacter(OWNER, preview()), (error) => removalErrorCode(error) === "has_other_chats");
  world({ rpc: { retire_character: new Error("under_review") } });
  await assert.rejects(() => retireCharacter(OWNER, preview()), (error) => removalErrorCode(error) === "under_review");
  assert.equal(removalErrorCode(new Error("something else")), "unknown");
  assert.equal(removalErrorCode(undefined), "unknown");
});

test("10. removed characters leave every list, but can still be opened so old chats load", async () => {
  const live = row({ id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", name: "Live", visibility: "public" });
  const gone = row({ id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", name: "Gone", visibility: "public", retired_at: "2027-01-01T00:00:00Z" });
  world({ rows: { list: [live, gone] } });
  assert.deepEqual((await listDiscoverCharacters()).map((c) => c.name), ["Live"]);
  assert.deepEqual((await listOwnCharacters(OWNER)).map((c) => c.name), ["Live"]);
  world({ rows: { one: gone } });
  const opened = await getCharacter(gone.id);
  assert.equal(opened.name, "Gone");
  assert.ok(opened.retiredAt);
});

test("11. the owner tools use the same server functions, with a reason, and list what the server returns", async () => {
  const calls = world({
    rpc: {
      admin_list_characters: [{ id: CID, name: "Mira", visibility: "public", owner_id: OWNER, owner_email: "a@b.c", has_upload: true, has_picture: true, retired_at: null, retired_reason: null, chats: 4, other_users_chats: 3, memories: 2, reports: 1, open_reports: 1, open_escalations: 0, investigations: 1, created_at: "2027-01-01T00:00:00Z" }],
      remove_character_picture: { ok: true, changed: true, file_path: null, file_left_for_cleanup: true },
      retire_character: { ok: true, changed: true, chats: 4, other_users_chats: 3, memories: 2, reports: 1 },
    },
  });
  const list = await adminListCharacters("mira");
  assert.equal(list[0].otherUsersChats, 3);
  assert.equal(list[0].openReports, 1);
  assert.equal(rpcCalls(calls, "admin_list_characters")[0].body.p_query, "mira");
  const pic = await adminRemovePicture(CID, "against the rules");
  assert.equal(pic.fileLeftForCleanup, true);
  assert.equal(pic.filePath, null);
  assert.equal(rpcCalls(calls, "remove_character_picture")[0].body.p_reason, "against the rules");
  await adminRetireCharacter(CID, "reported");
  assert.equal(rpcCalls(calls, "retire_character")[0].body.p_reason, "reported");
  assert.equal(rpcCalls(calls, "retire_character")[0].body.p_confirm, "RETIRE");
  assert.equal(storageCalls(calls).length, 0, "an owner session never deletes another person's file");
});

test("12. no screen calls a hard delete, and the screens use the service, not the database", () => {
  const screens = [
    "src/components/RemoveCharacterSheet.tsx", "src/components/EditAvatarSheet.tsx", "src/screens/CharacterProfileScreen.tsx",
    "src/screens/ConversationScreen.tsx", "src/admin/CharactersView.tsx",
  ].map(read).join("\n");
  assert.ok(!/deleteCharacter\s*\(/.test(screens));
  assert.ok(!/supabase\.(from|rpc|storage)/.test(screens), "the screens never talk to Supabase directly");
  assert.ok(!/service_role/i.test(screens));
  assert.ok(read("src/screens/ConversationScreen.tsx").includes("character.retiredAt"));
  assert.ok(read("src/admin/AdminCentre.tsx").includes('"characters"'));
});

test("13. nothing in the app or the API deletes a character row, and the old helper is gone", () => {
  const files = [];
  const walk = (dir) => {
    for (const name of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, name.name);
      if (name.isDirectory()) walk(full);
      else if (/\.(ts|tsx)$/.test(name.name)) files.push(full);
    }
  };
  walk(path.join(root, "src"));
  walk(path.join(root, "api"));
  assert.ok(files.length > 50, "the scan really found the source files");
  for (const file of files) {
    const text = fs.readFileSync(file, "utf8");
    assert.ok(!/deleteCharacter/.test(text), `${file} still mentions deleteCharacter`);
    assert.ok(!/from\(\s*(["']characters["']|TABLE)\s*\)\s*\.delete/.test(text.replace(/\s+/g, " ")) || /draft/i.test(file), `${file} deletes from the characters table`);
  }
  assert.ok(!/\.delete\(\)/.test(read("src/characters/character.repository.ts")), "the character repository has no delete call at all");
});

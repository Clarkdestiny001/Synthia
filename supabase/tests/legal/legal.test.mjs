import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const m = await import(process.env.LEGAL_BUNDLE);
const root = process.env.LEGAL_ROOT;
const docs = Object.values(m.LEGAL_DOCUMENTS);

test("both documents exist, have sections and carry the version recorded at registration", () => {
  assert.equal(docs.length, 2);
  assert.equal(m.LEGAL_DOCUMENTS.terms.version, m.TERMS_VERSION);
  assert.equal(m.LEGAL_DOCUMENTS.privacy.version, m.PRIVACY_VERSION);
  for (const d of docs) assert.ok(d.sections.length >= 10, d.id);
});

test("no em or en dashes anywhere in the documents", () => {
  for (const d of docs) assert.ok(!/[\u2013\u2014]/.test(m.documentText(d)), d.id);
});

test("no invented contact email, address or phone: the only email is the operator's own contact address", () => {
  for (const d of docs) {
    const text = m.documentText(d);
    assert.ok(!/[\w.+-]+@[\w-]+\.[\w.]+/.test(text.split(m.PENDING.contactEmail).join("")), `${d.id} has another email address`);
    assert.ok(text.includes(m.PENDING.contactEmail) && text.includes(m.PENDING.operatorName), `${d.id} should show the operator name and contact email`);
    assert.ok(!/https?:\/\//.test(text), `${d.id} has a link`);
    assert.ok(!/\b\d{1,3}\s+\w+\s+(street|road|avenue|st\.|rd\.)\b/i.test(text), `${d.id} has a street address`);
    assert.ok(!/postal address of the operator|registered office|company number|kvk/i.test(text), `${d.id} mentions an address or a company registration`);
    assert.ok(!/\[To be added by the operator/.test(text), `${d.id} still has an unfilled gap`);
  }
  assert.deepEqual(Object.keys(m.PENDING).sort(), ["contactEmail", "operatorName"]);
});

test("both documents say Synthia is run by an individual and not a registered company", () => {
  for (const d of docs) assert.ok(/run by an individual, not by a registered company/.test(m.documentText(d)), d.id);
});

test("the documents stay short and make no security-guarantee or retention-period claims", () => {
  const words = docs.map((d) => m.documentText(d).split(/\s+/).length);
  assert.ok(words[0] < 1500 && words[1] < 2100, `too long: ${words.join(", ")}`);
  for (const d of docs) {
    const text = m.documentText(d);
    assert.ok(!/(days|months|years)\b.*(retain|kept|deleted after)|retained for/i.test(text.replace(/up to 1,000 characters/g, "")), `${d.id} states a retention period`);
    assert.ok(!/(industry[- ]standard|bank[- ]grade|state[- ]of[- ]the[- ]art|end[- ]to[- ]end encrypt|100% secure|guarantee that)/i.test(text), `${d.id} guarantees security`);
  }
  assert.ok(/No fixed retention periods have been set/.test(m.documentText(m.LEGAL_DOCUMENTS.privacy)));
});

test("age statements match the policy: adults only for now, never the old 13", () => {
  for (const d of docs) {
    const text = m.documentText(d);
    assert.ok(/18/.test(text), d.id);
    assert.ok(!/(at least|aged?|over|under|from) 13\b|13 (years|or older)/i.test(text), `${d.id} mentions an age of 13`);
  }
});

test("the documents make no compliance claim and do not promise payments or deletion tools that do not exist", () => {
  for (const d of docs) {
    const text = m.documentText(d).toLowerCase();
    assert.ok(!/(we are|is|are) (fully )?(gdpr|ccpa|ndpa)[- ]compliant/.test(text), d.id);
    assert.ok(!/we (never|do not) sell/.test(text), d.id);
  }
  const privacy = m.documentText(m.LEGAL_DOCUMENTS.privacy);
  assert.ok(/Only the operator can do the rest/.test(privacy));
  assert.ok(/delete your account \(Profile, Account details, Delete account\)/.test(privacy) && /Export my data/.test(privacy) && !/there is no export tool/.test(privacy));
  assert.ok(!/delete your account,/.test(privacy) && !/There is no delete-account button/.test(m.documentText(m.LEGAL_DOCUMENTS.terms)));
  assert.ok(/takes no payments/i.test(m.documentText(m.LEGAL_DOCUMENTS.terms)));
});

test("every language has the new keys", () => {
  const dir = path.join(root, "src/i18n/dictionaries");
  const keys = ["auth.step.progress", "auth.step.dob.title", "auth.step.dob.sub", "auth.step.country.title", "auth.step.country.sub", "auth.step.account.title", "auth.step.account.sub", "legal.read", "legal.terms.title", "legal.privacy.title"];
  for (const f of fs.readdirSync(dir).filter((n) => n !== "types.ts")) {
    const s = fs.readFileSync(path.join(dir, f), "utf8");
    for (const k of keys) assert.ok(s.includes(`"${k}"`), `${f} lacks ${k}`);
    assert.ok(!/[\u2013\u2014]/.test(keys.map((k) => (s.match(new RegExp(`"${k.replace(/\./g, "\\.")}": "([^"]*)"`)) || [])[1] || "").join("")), `${f} has a dash in the new keys`);
  }
});

test("/terms and /privacy open the documents, other paths are unchanged", () => {
  assert.deepEqual(m.parsePath("/terms"), { kind: "legal", doc: "terms" });
  assert.deepEqual(m.parsePath("/privacy/"), { kind: "legal", doc: "privacy" });
  assert.equal(m.parsePath("/profile/privacy").kind, "profile-page");
  assert.equal(m.parsePath("/characters/abc").kind, "character");
  assert.equal(m.parsePath("/").kind, "home");
});

function fakeHistory() {
  const stack = [{ state: { synthia: true, idx: 1, authBase: 0, authStep: "signup" } }];
  let i = 0;
  return {
    get state() { return stack[i].state; },
    pushState(s) { stack.splice(i + 1); stack.push({ state: s }); i += 1; },
    replaceState(s) { stack[i] = { state: s }; },
    back() { i = Math.max(0, i - 1); },
    go(d) { i = Math.max(0, Math.min(stack.length - 1, i + d)); },
  };
}

test("sign-up steps each take one history entry, back removes one step, and finishing sign-in removes them all", () => {
  const h = fakeHistory();
  assert.equal(m.authStepOf(h), "signup");
  m.pushAuthEntry("signup-country", h);
  m.pushAuthEntry("signup-account", h);
  assert.equal(m.authStepOf(h), "signup-account");
  h.back();
  assert.equal(m.authStepOf(h), "signup-country");
  h.back();
  assert.equal(m.authStepOf(h), "signup");
  m.pushAuthEntry("signup-country", h);
  m.pushAuthEntry("signup-account", h);
  assert.equal(m.leaveAuth(h), 3);
  m.replaceAuthStep("signin", h);
});

test("privacy policy matches the implementation: no device voice, no character or chat deletion promise, no memory expiry, no automatic deletion", () => {
  const t = m.documentText(m.LEGAL_DOCUMENTS.privacy);
  assert.ok(!/can use your device's own voice/i.test(t));
  assert.ok(/does not fall back to your device's voice/.test(t));
  assert.ok(!/delete (memories and )?your own characters/i.test(t));
  assert.ok(/There is no button to delete a whole chat yet/.test(t));
  assert.ok(!/(memories|some memories) (are given an expiry|expire on their own)/i.test(t));
  assert.ok(/nothing removes it when that date passes/.test(t));
  assert.ok(/nothing is deleted automatically/.test(t));
  assert.ok(/kept without your name or email/.test(t));
  assert.ok(!/standard contractual clauses (apply|protect)|adequate (level of )?protection/i.test(t));
  assert.ok(/has not made a separate transfer assessment/.test(t));
  assert.ok(/not a lawyer/.test(t));
});

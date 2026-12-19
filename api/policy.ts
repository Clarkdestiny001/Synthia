// Age and country gate endpoints. Edge runtime.
//
// POST { action: "precheck", dob, country }   no sign in needed. Tells the sign up form whether the person can register.
//                                             Nothing about the person is stored; only the decision is logged, without the date of birth.
// POST { action: "check" }                    signed in. Returns the current decision (never the date of birth).
// POST { action: "submit", dob, country, termsVersion, privacyVersion }
//                                             signed in. Used by Apple and Google sign ins and by older accounts that have no date of birth yet.
//
// The rules are in the database. This file only passes values through and fails closed.

import { checkPolicy, detectCountry, serverRpc, verifiedUserId } from "./_lib/policy";

export const config = { runtime: "edge" };

const DOB = /^\d{4}-\d{2}-\d{2}$/;
const COUNTRY = /^[A-Za-z]{2}$/;
const VERSION = /^[A-Za-z0-9._-]{1,16}$/;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
}

export default async function handler(req: Request): Promise<Response> {
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return json({ error: "Invalid request." }, 400);
  }

  try {
    if (body.action === "precheck") {
      const dob = typeof body.dob === "string" && DOB.test(body.dob) ? body.dob : null;
      const country = typeof body.country === "string" && COUNTRY.test(body.country) ? body.country.toUpperCase() : null;
      if (!dob || !country) return json({ error: "Invalid request." }, 400);
      const result = await serverRpc<Record<string, unknown>>("policy_precheck_server", { p_dob: dob, p_country: country, p_detected: detectCountry(req) });
      if (!result) return json({ error: "policy_unavailable" }, 503);
      return json(result);
    }

    const userId = await verifiedUserId(req);
    if (!userId) return json({ error: "Unauthorized" }, 401);

    if (body.action === "check") {
      const policy = await checkPolicy(req, userId, "session");
      if (!policy) return json({ error: "policy_unavailable" }, 503);
      return json(policy);
    }

    if (body.action === "submit") {
      // Either may be left out when the account already has it saved. The database keeps a saved date of birth
      // and a saved country locked, and asks again for anything still missing.
      const dob = typeof body.dob === "string" && DOB.test(body.dob) ? body.dob : null;
      const country = typeof body.country === "string" && COUNTRY.test(body.country) ? body.country.toUpperCase() : null;
      if ((body.dob != null && !dob) || (body.country != null && !country)) return json({ error: "Invalid request." }, 400);
      const terms = typeof body.termsVersion === "string" && VERSION.test(body.termsVersion) ? body.termsVersion : null;
      const privacy = typeof body.privacyVersion === "string" && VERSION.test(body.privacyVersion) ? body.privacyVersion : null;
      if (!terms || !privacy) return json({ error: "Invalid request." }, 400);
      const result = await serverRpc<Record<string, unknown>>("submit_age_gate_server", {
        p_user: userId,
        p_dob: dob,
        p_country: country,
        p_terms_version: terms,
        p_privacy_version: privacy,
        p_detected: detectCountry(req),
      });
      if (!result) return json({ error: "policy_unavailable" }, 503);
      return json(result);
    }

    return json({ error: "Invalid request." }, 400);
  } catch (error) {
    console.error("[api/policy] unhandled", error);
    return json({ error: "Something went wrong." }, 500);
  }
}

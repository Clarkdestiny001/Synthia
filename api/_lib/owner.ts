/**
 * Is the signed in account a platform owner?
 *
 * The answer comes only from the database, asked as the signed in user: is_platform_admin() reads the caller's
 * own id from the verified token. Nothing the person typed is ever used. Any failure means "not an owner", so a
 * broken check can never hand out owner access. The difference from the old version is that a failure is now
 * reported as its own status ("check_failed"), so the server log can tell "not an owner" apart from "the check
 * could not be made". Before, both looked the same and nobody could tell which one had happened.
 */
export type OwnerStatus = "owner" | "not_owner" | "check_failed";

export interface OwnerCheck {
  isOwner: boolean;
  status: OwnerStatus;
}

export interface OwnerCheckEnv {
  supabaseUrl: string;
  anonKey: string;
  /** Replaced in tests. */
  fetchImpl?: typeof fetch;
}

export async function checkOwner(token: string, env: OwnerCheckEnv): Promise<OwnerCheck> {
  if (!token || !env.supabaseUrl || !env.anonKey) return { isOwner: false, status: "check_failed" };
  const doFetch = env.fetchImpl ?? fetch;
  try {
    const response = await doFetch(`${env.supabaseUrl}/rest/v1/rpc/is_platform_admin`, {
      method: "POST",
      headers: { "content-type": "application/json", apikey: env.anonKey, authorization: `Bearer ${token}` },
      body: "{}",
    });
    if (!response.ok) return { isOwner: false, status: "check_failed" };
    const answer = await response.json();
    if (answer === true) return { isOwner: true, status: "owner" };
    if (answer === false) return { isOwner: false, status: "not_owner" };
    return { isOwner: false, status: "check_failed" };
  } catch {
    return { isOwner: false, status: "check_failed" };
  }
}

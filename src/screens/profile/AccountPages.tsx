import { useState, type FormEvent } from "react";
import { useAuth } from "../../auth/AuthProvider";
import { supabase } from "../../lib/supabase";
import { cleanName, readUserProfile } from "../../lib/userProfile";
import { Field, InfoCard, PrimaryButton, Section } from "./ui";

function formatBirthDate(value?: string): string {
  if (!value) return "Not set";
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return value;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return date.toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" });
}

/** Name is editable. Email and date of birth are shown but not changed here. */
export function AccountDetailsPage() {
  const { user, saveProfile } = useAuth();
  const profile = readUserProfile(user);
  const [name, setName] = useState(profile.name ?? "");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const cleaned = cleanName(name);
  const changed = cleaned !== (profile.name ?? "");
  const canSave = changed && cleaned.length >= 2 && !!profile.dateOfBirth && !!profile.gender && !saving;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!canSave || !profile.dateOfBirth || !profile.gender) return;
    setSaving(true);
    setMessage(null);
    const { error } = await saveProfile({ name: cleaned, dateOfBirth: profile.dateOfBirth, gender: profile.gender });
    setSaving(false);
    if (error) setMessage({ ok: false, text: error });
    else {
      setName(cleaned);
      setMessage({ ok: true, text: "Saved." });
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <Field id="acct-name" label="Name" value={name} onChange={setName} autoComplete="name" maxLength={40} hint="This is what your characters call you." />
      <Field id="acct-email" label="Email" value={user?.email ?? ""} readOnly hint="Your email is how you sign in." />
      <Field id="acct-dob" label="Date of birth" value={formatBirthDate(profile.dateOfBirth)} readOnly />
      <Field
        id="acct-gender"
        label="Gender"
        value={profile.gender === "male" ? "Male" : profile.gender === "female" ? "Female" : "Not set"}
        readOnly
        hint="Date of birth and gender are set when you create your account."
      />
      {message && (
        <p role={message.ok ? "status" : "alert"} className={`px-1 text-caption ${message.ok ? "text-accent" : "text-coral"}`}>
          {message.text}
        </p>
      )}
      <PrimaryButton type="submit" disabled={!canSave}>
        {saving ? "Saving..." : "Save name"}
      </PrimaryButton>
    </form>
  );
}

function passwordProblem(message: string): string {
  const lower = message.toLowerCase();
  if (lower.includes("same") || lower.includes("different")) return "Choose a password you haven't used on this account.";
  if (lower.includes("reauth") || lower.includes("recent") || lower.includes("session") || lower.includes("jwt")) {
    return "For your security, sign out, sign back in, then try again.";
  }
  if (lower.includes("at least") || lower.includes("weak") || lower.includes("short")) return "Choose a password with at least 6 characters.";
  if (lower.includes("network") || lower.includes("fetch")) return "Couldn't reach the server. Check your connection and try again.";
  return "Couldn't change your password. Please try again.";
}

/** Change password and sign out of every device. Both use Supabase Auth directly, so no new backend. */
export function SecurityPage() {
  const { user } = useAuth();
  const [next, setNext] = useState("");
  const [again, setAgain] = useState("");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [confirmAll, setConfirmAll] = useState(false);
  const [signingOutAll, setSigningOutAll] = useState(false);

  async function changePassword(event: FormEvent) {
    event.preventDefault();
    if (next.length < 6) return setMessage({ ok: false, text: "Choose a password with at least 6 characters." });
    if (next !== again) return setMessage({ ok: false, text: "Those two passwords don't match." });
    setSaving(true);
    setMessage(null);
    const { error } = await supabase.auth.updateUser({ password: next });
    setSaving(false);
    if (error) return setMessage({ ok: false, text: passwordProblem(error.message) });
    setNext("");
    setAgain("");
    setMessage({ ok: true, text: "Password changed." });
  }

  async function signOutEverywhere() {
    setSigningOutAll(true);
    await supabase.auth.signOut({ scope: "global" });
    setSigningOutAll(false);
  }

  const verified = Boolean(user?.email_confirmed_at);

  return (
    <>
      <Section title="Sign in">
        <div className="flex flex-col gap-0.5 px-4 py-3">
          <p className="text-body font-medium text-text-primary">{user?.email ?? ""}</p>
          <p className="text-[0.8rem] text-text-tertiary">{verified ? "Email confirmed" : "Email not confirmed yet"}</p>
        </div>
      </Section>

      <form onSubmit={changePassword} className="flex flex-col gap-3">
        <p className="px-2 text-[0.75rem] font-semibold uppercase tracking-wide text-text-tertiary">Change password</p>
        <Field id="pw-new" label="New password" type="password" value={next} onChange={setNext} autoComplete="new-password" />
        <Field id="pw-again" label="Type it again" type="password" value={again} onChange={setAgain} autoComplete="new-password" />
        {message && (
          <p role={message.ok ? "status" : "alert"} className={`px-1 text-caption ${message.ok ? "text-accent" : "text-coral"}`}>
            {message.text}
          </p>
        )}
        <PrimaryButton type="submit" disabled={saving || !next || !again}>
          {saving ? "Saving..." : "Change password"}
        </PrimaryButton>
      </form>

      <InfoCard title="Sign out everywhere">
        <p>Signs you out on this phone and on every other device where you are signed in. Use it if you lost a device or think someone else has access.</p>
        {confirmAll ? (
          <div className="mt-1 flex gap-2">
            <button
              type="button"
              onClick={() => void signOutEverywhere()}
              disabled={signingOutAll}
              className="min-h-[2.75rem] flex-1 rounded-full bg-coral px-4 text-[0.9rem] font-semibold text-white active:scale-[0.98] disabled:opacity-50"
            >
              {signingOutAll ? "Signing out..." : "Yes, sign out everywhere"}
            </button>
            <button
              type="button"
              onClick={() => setConfirmAll(false)}
              className="min-h-[2.75rem] rounded-full border border-[var(--glass-1-border)] px-4 text-[0.9rem] font-semibold text-text-primary active:scale-[0.98]"
            >
              Cancel
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setConfirmAll(true)}
            className="mt-1 min-h-[2.75rem] w-fit rounded-full border border-[var(--glass-1-border)] px-4 text-[0.9rem] font-semibold text-coral active:scale-[0.98]"
          >
            Sign out of all devices
          </button>
        )}
      </InfoCard>
    </>
  );
}

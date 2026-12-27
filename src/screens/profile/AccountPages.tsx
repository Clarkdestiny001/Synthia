import { useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { useAuth } from "../../auth/AuthProvider";
import { formatDate, tr, useT } from "../../i18n";
import { EditProfilePictureSheet } from "../../components/EditProfilePictureSheet";
import { UserAvatar } from "../../components/UserAvatar";
import { supabase } from "../../lib/supabase";
import { cleanName, isProfileComplete, readUserProfile } from "../../lib/userProfile";
import { ProfileSetupScreen } from "../../auth/ProfileSetupScreen";
import { deleteMyAccount } from "../../account/deleteAccount";
import { Field, PrimaryButton } from "./ui";

function formatBirthDate(value?: string): string {
  if (!value) return tr("profile.account.notSet");
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return value;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return formatDate(date, { year: "numeric", month: "long", day: "numeric" });
}

/** Name is editable. Email and date of birth are shown but not changed here. */
export function AccountDetailsPage() {
  const { t } = useT();
  const { user, saveProfile } = useAuth();
  const profile = readUserProfile(user);
  const [name, setName] = useState(profile.name ?? "");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [pictureOpen, setPictureOpen] = useState(false);
  const [completeOpen, setCompleteOpen] = useState(false);

  const cleaned = cleanName(name);
  const changed = cleaned !== (profile.name ?? "");
  const canSave = changed && cleaned.length >= 2 && !!profile.gender && !saving;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!canSave || !profile.gender) return;
    setSaving(true);
    setMessage(null);
    const { error } = await saveProfile({ name: cleaned, gender: profile.gender });
    setSaving(false);
    if (error) setMessage({ ok: false, text: error });
    else {
      setName(cleaned);
      setMessage({ ok: true, text: t("profile.account.saved") });
    }
  }

  return (
    <>
    <form onSubmit={submit} className="flex flex-col gap-4">
      <div className="flex items-center gap-4 border-b border-[var(--glass-1-border)] pb-4">
        <UserAvatar url={profile.avatarUrl} name={profile.name ?? user?.email ?? ""} className="h-16 w-16 text-[1.6rem]" />
        <div className="min-w-0 flex-1">
          <p className="text-body font-semibold text-text-primary">{t("profile.account.pictureTitle")}</p>
          <p className="text-[0.8rem] leading-snug text-text-tertiary">{profile.avatarUrl ? t("profile.account.pictureHas") : t("profile.account.pictureNone")}</p>
        </div>
        <button type="button" onClick={() => setPictureOpen(true)} className="rounded-full bg-[color-mix(in_srgb,var(--accent)_14%,transparent)] px-3.5 py-2 text-caption font-semibold text-accent active:scale-95">
          {profile.avatarUrl ? t("profile.account.change") : t("profile.account.add")}
        </button>
      </div>
      {!isProfileComplete(user) && (
        <button
          type="button"
          onClick={() => setCompleteOpen(true)}
          className="self-start rounded-full bg-[color-mix(in_srgb,var(--accent)_14%,transparent)] px-4 py-2 text-caption font-semibold text-accent active:scale-95"
        >
          {t("profile.account.complete")}
        </button>
      )}
      <Field id="acct-name" label={t("profile.account.name")} value={name} onChange={setName} autoComplete="name" maxLength={40} />
      <Field id="acct-email" label={t("profile.account.email")} value={user?.email ?? ""} readOnly />
      {profile.dateOfBirth && <Field id="acct-dob" label={t("profile.account.dob")} value={formatBirthDate(profile.dateOfBirth)} readOnly />}
      <Field
        id="acct-gender"
        label={t("profile.account.gender")}
        value={profile.gender === "male" ? t("profile.account.male") : profile.gender === "female" ? t("profile.account.female") : t("profile.account.notSet")}
        readOnly
      />
      {message && (
        <p role={message.ok ? "status" : "alert"} className={`px-1 text-caption ${message.ok ? "text-accent" : "text-coral"}`}>
          {message.text}
        </p>
      )}
      <PrimaryButton type="submit" disabled={!canSave}>
        {saving ? t("common.saving") : t("profile.account.saveName")}
      </PrimaryButton>
    </form>
    <DeleteAccountSection />
    {pictureOpen && <EditProfilePictureSheet onClose={() => setPictureOpen(false)} />}
    {completeOpen &&
      createPortal(
        <div className="fixed inset-0 z-[70] overflow-y-auto">
          <ProfileSetupScreen onClose={() => setCompleteOpen(false)} />
        </div>,
        document.body
      )}
    </>
  );
}

/** Delete the whole account. Asks for a typed word first, and says plainly what goes and what stays. */
function DeleteAccountSection() {
  const { t } = useT();
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [word, setWord] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ready = word === "DELETE" && !busy && !!user;

  async function run() {
    if (!user || !ready) return;
    setBusy(true);
    setError(null);
    const result = await deleteMyAccount(user.id);
    if (result.ok) {
      window.location.replace("/");
      return;
    }
    setBusy(false);
    setError(t(result.reason === "files" ? "profile.delete.errFiles" : result.reason === "admin" ? "profile.delete.errAdmin" : "profile.delete.errFailed"));
  }

  if (!open) {
    return (
      <div className="mt-6 border-t border-[var(--glass-1-border)] pt-4">
        <button type="button" onClick={() => setOpen(true)} className="flex min-h-[2.75rem] w-full items-center px-1 text-body font-semibold text-coral active:scale-[0.98]">
          {t("profile.delete.row")}
        </button>
      </div>
    );
  }

  return (
    <div className="mt-6 flex flex-col gap-3 rounded-2xl border border-coral p-4">
      <p className="text-body font-semibold text-text-primary">{t("profile.delete.title")}</p>
      <p className="text-[0.9rem] leading-snug text-text-secondary">{t("profile.delete.warn")}</p>
      <p className="text-[0.9rem] leading-snug text-text-secondary">{t("profile.delete.characters")}</p>
      <p className="text-[0.8rem] leading-snug text-text-tertiary">{t("profile.delete.kept")}</p>
      <Field id="delete-confirm" label={t("profile.delete.typeLabel")} value={word} onChange={setWord} autoComplete="off" maxLength={10} />
      {error && (
        <p role="alert" className="px-1 text-caption text-coral">
          {error}
        </p>
      )}
      <button
        type="button"
        onClick={() => void run()}
        disabled={!ready}
        className="min-h-[2.75rem] rounded-full bg-coral px-5 py-2.5 text-body font-semibold text-white disabled:opacity-40 active:scale-[0.98]"
      >
        {busy ? t("profile.delete.working") : t("profile.delete.confirm")}
      </button>
      <button
        type="button"
        onClick={() => {
          setOpen(false);
          setWord("");
          setError(null);
        }}
        disabled={busy}
        className="min-h-[2.75rem] px-5 py-2.5 text-body font-semibold text-text-secondary active:scale-[0.98]"
      >
        {t("profile.delete.keep")}
      </button>
    </div>
  );
}

function passwordProblem(message: string): string {
  const lower = message.toLowerCase();
  if (lower.includes("same") || lower.includes("different")) return tr("profile.security.pwSame");
  if (lower.includes("reauth") || lower.includes("recent") || lower.includes("session") || lower.includes("jwt")) {
    return tr("profile.security.pwReauth");
  }
  if (lower.includes("at least") || lower.includes("weak") || lower.includes("short")) return tr("profile.security.pwShort");
  if (lower.includes("network") || lower.includes("fetch")) return tr("profile.security.pwNetwork");
  return tr("profile.security.pwFailed");
}

/** Change password and sign out of every device. Both use Supabase Auth directly, so no new backend. */
export function SecurityPage() {
  const { t } = useT();
  const { user } = useAuth();
  const [next, setNext] = useState("");
  const [again, setAgain] = useState("");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [confirmAll, setConfirmAll] = useState(false);
  const [signingOutAll, setSigningOutAll] = useState(false);

  async function changePassword(event: FormEvent) {
    event.preventDefault();
    if (next.length < 6) return setMessage({ ok: false, text: t("profile.security.pwShort") });
    if (next !== again) return setMessage({ ok: false, text: t("profile.security.pwMismatch") });
    setSaving(true);
    setMessage(null);
    const { error } = await supabase.auth.updateUser({ password: next });
    setSaving(false);
    if (error) return setMessage({ ok: false, text: passwordProblem(error.message) });
    setNext("");
    setAgain("");
    setMessage({ ok: true, text: t("profile.security.pwChanged") });
  }

  async function signOutEverywhere() {
    setSigningOutAll(true);
    await supabase.auth.signOut({ scope: "global" });
    setSigningOutAll(false);
  }

  const verified = Boolean(user?.email_confirmed_at);
  const input =
    "min-h-[2.75rem] w-full bg-transparent px-4 text-[0.95rem] text-text-primary placeholder:text-text-tertiary focus:outline-none";

  return (
    <div className="flex flex-col gap-6">
      {/* Email: the address large, its status as a small marker beside it. */}
      <section className="flex flex-col gap-2">
        <h2 className="px-1 text-[0.75rem] font-semibold uppercase tracking-wide text-text-tertiary">{t("profile.security.signIn")}</h2>
        <div className="flex items-center gap-3 px-1">
          <p dir="ltr" className="min-w-0 flex-1 truncate text-[1rem] font-semibold text-text-primary">{user?.email ?? ""}</p>
          <span
            className={`flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-[0.75rem] font-semibold ${
              verified ? "bg-[color-mix(in_srgb,var(--accent)_16%,transparent)] text-accent" : "bg-[color-mix(in_srgb,var(--coral-400)_16%,transparent)] text-coral"
            }`}
          >
            <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${verified ? "bg-accent" : "bg-coral"}`} />
            {verified ? t("profile.security.confirmed") : t("profile.security.notConfirmed")}
          </span>
        </div>
      </section>

      {/* Password: both fields share one surface, split by a hairline. */}
      <form onSubmit={changePassword} className="flex flex-col gap-2">
        <h2 className="px-1 text-[0.75rem] font-semibold uppercase tracking-wide text-text-tertiary">{t("profile.security.changePassword")}</h2>
        <div className="divide-y divide-[var(--glass-1-border)] overflow-hidden rounded-xl bg-[color-mix(in_srgb,var(--text-primary)_7%,transparent)]">
          <input id="pw-new" type="password" value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" aria-label={t("profile.security.newPassword")} placeholder={t("profile.security.newPassword")} className={input} />
          <input id="pw-again" type="password" value={again} onChange={(e) => setAgain(e.target.value)} autoComplete="new-password" aria-label={t("profile.security.again")} placeholder={t("profile.security.again")} className={input} />
        </div>
        {message && (
          <p role={message.ok ? "status" : "alert"} className={`px-1 text-caption ${message.ok ? "text-accent" : "text-coral"}`}>
            {message.text}
          </p>
        )}
        <button
          type="submit"
          disabled={saving || !next || !again}
          className="min-h-[2.5rem] w-fit rounded-full bg-accent-strong px-5 text-[0.9rem] font-semibold text-white transition duration-fast ease-out active:scale-[0.98] disabled:opacity-40"
        >
          {saving ? t("common.saving") : t("profile.security.changePassword")}
        </button>
      </form>

      {/* Sign out everywhere: a quiet section at the foot of the page. */}
      <section className="flex flex-col gap-2 border-t border-[var(--glass-1-border)] pt-4">
        <h2 className="px-1 text-[0.95rem] font-semibold text-text-primary">{t("profile.security.outAllTitle")}</h2>
        <p className="px-1 text-[0.88rem] leading-snug text-text-secondary">{t("profile.security.outAllBody")}</p>
        {confirmAll ? (
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => void signOutEverywhere()}
              disabled={signingOutAll}
              className="min-h-[2.75rem] rounded-full bg-coral px-5 text-[0.9rem] font-semibold text-white active:scale-[0.98] disabled:opacity-50"
            >
              {signingOutAll ? t("profile.security.signingOut") : t("profile.security.outAllConfirm")}
            </button>
            <button type="button" onClick={() => setConfirmAll(false)} className="min-h-[2.75rem] rounded-full px-4 text-[0.9rem] font-semibold text-text-secondary active:scale-[0.98]">
              {t("common.cancel")}
            </button>
          </div>
        ) : (
          <button type="button" onClick={() => setConfirmAll(true)} className="min-h-[2.75rem] w-fit rounded-full px-1 text-[0.95rem] font-semibold text-coral active:scale-[0.98]">
            {t("profile.security.outAllButton")}
          </button>
        )}
      </section>
    </div>
  );
}

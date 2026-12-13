import { useState, type FormEvent } from "react";
import { useAuth } from "../../auth/AuthProvider";
import { formatDate, tr, useT } from "../../i18n";
import { EditProfilePictureSheet } from "../../components/EditProfilePictureSheet";
import { UserAvatar } from "../../components/UserAvatar";
import { supabase } from "../../lib/supabase";
import { cleanName, readUserProfile } from "../../lib/userProfile";
import { Field, InfoCard, PrimaryButton, Section } from "./ui";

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
      setMessage({ ok: true, text: t("profile.account.saved") });
    }
  }

  return (
    <>
    <form onSubmit={submit} className="flex flex-col gap-4">
      <div className="flex items-center gap-4 rounded-[1.25rem] border border-[var(--glass-1-border)] bg-[var(--bg-elevated)] px-4 py-3">
        <UserAvatar url={profile.avatarUrl} name={profile.name ?? user?.email ?? ""} className="h-16 w-16 text-[1.6rem]" />
        <div className="min-w-0 flex-1">
          <p className="text-body font-semibold text-text-primary">{t("profile.account.pictureTitle")}</p>
          <p className="text-[0.8rem] leading-snug text-text-tertiary">{profile.avatarUrl ? t("profile.account.pictureHas") : t("profile.account.pictureNone")}</p>
        </div>
        <button type="button" onClick={() => setPictureOpen(true)} className="rounded-full border border-[var(--glass-1-border)] px-3.5 py-2 text-caption font-semibold text-accent active:scale-95">
          {profile.avatarUrl ? t("profile.account.change") : t("profile.account.add")}
        </button>
      </div>
      <Field id="acct-name" label={t("profile.account.name")} value={name} onChange={setName} autoComplete="name" maxLength={40} hint={t("profile.account.nameHint")} />
      <Field id="acct-email" label={t("profile.account.email")} value={user?.email ?? ""} readOnly hint={t("profile.account.emailHint")} />
      <Field id="acct-dob" label={t("profile.account.dob")} value={formatBirthDate(profile.dateOfBirth)} readOnly />
      <Field
        id="acct-gender"
        label={t("profile.account.gender")}
        value={profile.gender === "male" ? t("profile.account.male") : profile.gender === "female" ? t("profile.account.female") : t("profile.account.notSet")}
        readOnly
        hint={t("profile.account.genderHint")}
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
    {pictureOpen && <EditProfilePictureSheet onClose={() => setPictureOpen(false)} />}
    </>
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

  return (
    <>
      <Section title={t("profile.security.signIn")}>
        <div className="flex flex-col gap-0.5 px-4 py-3">
          <p className="text-body font-medium text-text-primary">{user?.email ?? ""}</p>
          <p className="text-[0.8rem] text-text-tertiary">{verified ? t("profile.security.confirmed") : t("profile.security.notConfirmed")}</p>
        </div>
      </Section>

      <form onSubmit={changePassword} className="flex flex-col gap-3">
        <p className="px-2 text-[0.75rem] font-semibold uppercase tracking-wide text-text-tertiary">{t("profile.security.changePassword")}</p>
        <Field id="pw-new" label={t("profile.security.newPassword")} type="password" value={next} onChange={setNext} autoComplete="new-password" />
        <Field id="pw-again" label={t("profile.security.again")} type="password" value={again} onChange={setAgain} autoComplete="new-password" />
        {message && (
          <p role={message.ok ? "status" : "alert"} className={`px-1 text-caption ${message.ok ? "text-accent" : "text-coral"}`}>
            {message.text}
          </p>
        )}
        <PrimaryButton type="submit" disabled={saving || !next || !again}>
          {saving ? t("common.saving") : t("profile.security.changePassword")}
        </PrimaryButton>
      </form>

      <InfoCard title={t("profile.security.outAllTitle")}>
        <p>{t("profile.security.outAllBody")}</p>
        {confirmAll ? (
          <div className="mt-1 flex gap-2">
            <button
              type="button"
              onClick={() => void signOutEverywhere()}
              disabled={signingOutAll}
              className="min-h-[2.75rem] flex-1 rounded-full bg-coral px-4 text-[0.9rem] font-semibold text-white active:scale-[0.98] disabled:opacity-50"
            >
              {signingOutAll ? t("profile.security.signingOut") : t("profile.security.outAllConfirm")}
            </button>
            <button
              type="button"
              onClick={() => setConfirmAll(false)}
              className="min-h-[2.75rem] rounded-full border border-[var(--glass-1-border)] px-4 text-[0.9rem] font-semibold text-text-primary active:scale-[0.98]"
            >
              {t("common.cancel")}
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setConfirmAll(true)}
            className="mt-1 min-h-[2.75rem] w-fit rounded-full border border-[var(--glass-1-border)] px-4 text-[0.9rem] font-semibold text-coral active:scale-[0.98]"
          >
            {t("profile.security.outAllButton")}
          </button>
        )}
      </InfoCard>
    </>
  );
}

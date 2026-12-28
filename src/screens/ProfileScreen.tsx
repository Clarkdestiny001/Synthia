import { useEffect, useState } from "react";
import { languageInfo, useT } from "../i18n";
import { EditProfilePictureSheet } from "../components/EditProfilePictureSheet";
import { UserAvatar } from "../components/UserAvatar";
import { MyReportsPage } from "../components/MyReportsPage";
import { ProactiveSettingsPage } from "../components/ProactiveSettingsPage";
import { useAuth } from "../auth/AuthProvider";
import { readUserProfile } from "../lib/userProfile";
import { goBack, parseProfileView, pushScreen } from "../navigation/appHistory";
import { BackIcon, BellIcon, CameraIcon, ChatIcon, FileIcon, FlagIcon, LogOutIcon, RetryIcon, SendIcon, UserIcon } from "../components/icons";
import { DatabaseIcon, DownloadIcon, GlobeIcon, InfoIcon, LockIcon, PaletteIcon, ShieldIcon } from "../components/settingsIcons";
import { AccountDetailsPage, SecurityPage } from "./profile/AccountPages";
import { AboutPage, LegalPage, UpdatesPage } from "./profile/AboutPages";
import { AppearancePage } from "./profile/AppearancePage";
import { LanguagePage } from "./profile/LanguagePage";
import { FeedbackPage } from "./profile/FeedbackPage";
import { DataPrivacyPage, ImportMemoryPage, MemoryPage } from "./profile/MemoryPages";
import { Row, Section } from "./profile/ui";
import { AdminCentre } from "../admin/AdminCentre";
import { useIsPlatformAdmin } from "../admin/useIsPlatformAdmin";

interface ProfileScreenProps {
  onBack: () => void;
  /** Opens a chat with Synthia to report a problem. */
  onReportProblem: () => void;
  /** Opens the report screen so the person can report an avatar. */
  onReportAvatar: () => void;
}

/** Each page has its own address, /profile/<slug>, so the browser's back button steps out of it. */
const PAGE_TITLES = {
  account: "profile.page.account",
  security: "profile.page.security",
  notifications: "profile.page.notifications",
  appearance: "profile.page.appearance",
  language: "language.title",
  memory: "profile.page.memory",
  "import-memory": "profile.page.importMemory",
  privacy: "profile.page.privacy",
  reports: "profile.page.reports",
  feedback: "profile.page.feedback",
  about: "profile.page.about",
  updates: "profile.page.updates",
  legal: "profile.page.legal",
  // The Admin Centre has its own English title, see the header below. This key is never shown for it.
  admin: "profile.title",
} as const;

type View = keyof typeof PAGE_TITLES;

function viewFromPath(): View | null {
  if (typeof window === "undefined") return null;
  const slug = parseProfileView(window.location.pathname);
  return slug && slug in PAGE_TITLES ? (slug as View) : null;
}

export function ProfileScreen({ onBack, onReportProblem, onReportAvatar }: ProfileScreenProps) {
  const { user, signOut } = useAuth();
  const [view, setView] = useState<View | null>(viewFromPath);
  const profile = readUserProfile(user);
  const [pictureOpen, setPictureOpen] = useState(false);
  const { t, language } = useT();
  const adminAccess = useIsPlatformAdmin(user?.id);

  // The address is the truth: browser back, the phone's back action and the swipe all change it, and this follows.
  useEffect(() => {
    const onPop = () => setView(viewFromPath());
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  function open(next: View) {
    pushScreen(`/profile/${next}`, {}, window.history, window.location.pathname);
    setView(next);
  }

  function back() {
    if (view === null) return onBack();
    if (goBack("/profile") === "fallback") setView(null);
  }

  return (
    <div className="atmosphere isolate min-h-screen">
      <header className="chrome-surface sticky top-0 z-10 border-b border-[var(--glass-1-border)] px-4 py-2">
        <div className="mx-auto flex max-w-xl items-center gap-2">
          <button type="button" onClick={back} aria-label={t("common.back")} className="flex h-10 w-10 items-center justify-center rounded-full text-text-primary active:scale-90">
            <BackIcon className="h-5 w-5" />
          </button>
          <h1 className="text-[1.0625rem] font-semibold tracking-tight text-text-primary">{view === "admin" ? "Synthia's Admin Centre" : view ? t(PAGE_TITLES[view]) : t("profile.title")}</h1>
        </div>
      </header>

      <main className="enter-rise mx-auto flex max-w-xl flex-col gap-5 px-4 pb-12 pt-4">
        {view === null && (
          <>
            <div className="flex flex-col items-center gap-1 rounded-3xl border border-[var(--glass-1-border)] bg-[var(--bg-elevated)] px-4 py-6 text-center shadow-sm">
              <button type="button" onClick={() => setPictureOpen(true)} aria-label={t("profile.changePicture")} className="relative mb-2 rounded-full active:scale-95">
                <UserAvatar url={profile.avatarUrl} name={profile.name ?? user?.email ?? "?"} className="h-20 w-20 text-[2rem]" />
                <span aria-hidden="true" className="absolute -bottom-0.5 -end-0.5 flex h-8 w-8 items-center justify-center rounded-full border-2 border-[var(--bg-elevated)] bg-accent-strong text-white shadow-sm">
                  <CameraIcon className="h-4 w-4" />
                </span>
              </button>
              <p className="max-w-full truncate text-[1.2rem] font-semibold text-text-primary">{profile.name ?? t("profile.yourProfile")}</p>
              <p className="max-w-full truncate text-[0.9rem] text-text-secondary">{user?.email ?? ""}</p>
            </div>

            <Section title={t("profile.section.account")}>
              <Row icon={UserIcon} label={t("profile.page.account")} onClick={() => open("account")} />
              <Row icon={LockIcon} label={t("profile.page.security")} onClick={() => open("security")} />
            </Section>

            <Section title={t("profile.section.preferences")}>
              <Row icon={BellIcon} label={t("profile.page.notifications")} onClick={() => open("notifications")} />
              <Row icon={PaletteIcon} label={t("profile.page.appearance")} onClick={() => open("appearance")} />
              <Row icon={GlobeIcon} label={t("profile.language")} value={languageInfo(language).name} onClick={() => open("language")} />
            </Section>

            <Section title={t("profile.section.memoryPrivacy")}>
              <Row icon={DatabaseIcon} label={t("profile.page.memory")} onClick={() => open("memory")} />
              <Row icon={DownloadIcon} label={t("profile.page.importMemory")} onClick={() => open("import-memory")} />
              <Row icon={ShieldIcon} label={t("profile.page.privacy")} onClick={() => open("privacy")} />
            </Section>

            <Section title={t("profile.section.support")}>
              <Row icon={FlagIcon} label={t("profile.reportAvatar")} onClick={onReportAvatar} />
              <Row icon={FileIcon} label={t("profile.page.reports")} onClick={() => open("reports")} />
              <Row icon={ChatIcon} label={t("profile.reportProblem")} onClick={onReportProblem} />
              <Row icon={SendIcon} label={t("profile.page.feedback")} onClick={() => open("feedback")} />
            </Section>

            <Section title={t("profile.section.aboutLegal")}>
              <Row icon={InfoIcon} label={t("profile.page.about")} onClick={() => open("about")} />
              <Row icon={RetryIcon} label={t("profile.page.updates")} onClick={() => open("updates")} />
              <Row icon={ShieldIcon} label={t("profile.page.legal")} onClick={() => open("legal")} />
            </Section>

            {adminAccess === "yes" && (
              <Section title="Administrator">
                <Row icon={ShieldIcon} label="Synthia's Admin Centre" onClick={() => open("admin")} />
              </Section>
            )}

            <button
              type="button"
              onClick={() => void signOut().then(onBack)}
              className="flex min-h-[3.5rem] w-full items-center justify-center gap-2 rounded-3xl border border-[var(--glass-1-border)] bg-[var(--bg-elevated)] px-5 py-2.5 text-body font-semibold text-coral shadow-sm active:scale-[0.98]"
            >
              <LogOutIcon className="h-[1.1rem] w-[1.1rem]" />
              {t("profile.signOut")}
            </button>
          </>
        )}

        {pictureOpen && view === null && <EditProfilePictureSheet onClose={() => setPictureOpen(false)} />}
        {view === "account" && <AccountDetailsPage />}
        {view === "security" && <SecurityPage />}
        {view === "notifications" && <ProactiveSettingsPage />}
        {view === "appearance" && <AppearancePage />}
        {view === "language" && <LanguagePage />}
        {view === "memory" && <MemoryPage />}
        {view === "import-memory" && <ImportMemoryPage />}
        {view === "privacy" && <DataPrivacyPage />}
        {view === "reports" && <MyReportsPage />}
        {view === "feedback" && <FeedbackPage onSent={back} />}
        {view === "about" && <AboutPage />}
        {view === "updates" && <UpdatesPage />}
        {view === "admin" && <AdminCentre />}
        {view === "legal" && <LegalPage onReportAvatar={onReportAvatar} onReportProblem={onReportProblem} />}
      </main>
    </div>
  );
}

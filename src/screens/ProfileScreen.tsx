import { useState, type ComponentType, type FormEvent, type ReactNode } from "react";
import { AppBackground, AppBackgroundSetting } from "../components/BackgroundPicker";
import { MyReportsPage } from "../components/MyReportsPage";
import { ProactiveSettingsPage } from "../components/ProactiveSettingsPage";
import { useAuth } from "../auth/AuthProvider";
import { supabase } from "../lib/supabase";
import { readUserProfile } from "../lib/userProfile";
import { useTheme } from "../theme/ThemeProvider";
import {
  BackIcon,
  BellIcon,
  ChatIcon,
  ChevronRightIcon,
  FlagIcon,
  LogOutIcon,
  MailIcon,
  MoonIcon,
  SendIcon,
  SunIcon,
} from "../components/icons";

interface ProfileScreenProps {
  onBack: () => void;
  /** Opens a chat with Synthia to report a problem. */
  onReportProblem: () => void;
  /** Opens the report screen so the person can report an avatar. */
  onReportAvatar: () => void;
}

type View = "main" | "appearance" | "feedback" | "notifications" | "chat" | "reports";

type IconComponent = ComponentType<{ className?: string }>;

const PAGE_TITLES: Record<View, string> = {
  main: "Profile",
  appearance: "Appearance",
  feedback: "Send feedback",
  notifications: "Notifications",
  chat: "Chat settings",
  reports: "My reports",
};

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <p className="px-2 text-[0.75rem] font-semibold uppercase tracking-wide text-text-tertiary">{title}</p>
      <div className="overflow-hidden rounded-[1.25rem] border border-[var(--glass-1-border)] bg-[var(--bg-elevated)]">
        {children}
      </div>
    </section>
  );
}

function Row({
  icon: Icon,
  label,
  value,
  note,
  onClick,
}: {
  icon: IconComponent;
  label: string;
  value?: string;
  note?: string;
  onClick?: () => void;
}) {
  const content = (
    <>
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[color-mix(in_srgb,var(--sky-400)_16%,transparent)] text-accent-strong">
        <Icon className="h-[1.1rem] w-[1.1rem]" />
      </span>
      <span className="min-w-0 flex-1 text-left">
        <span className="block text-body font-medium text-text-primary">{label}</span>
        {value && <span className="block truncate text-[0.8rem] text-text-tertiary">{value}</span>}
      </span>
      {note && <span className="shrink-0 text-[0.75rem] text-text-tertiary">{note}</span>}
      {onClick && <ChevronRightIcon className="h-4 w-4 shrink-0 text-text-tertiary" />}
    </>
  );
  const base = "flex w-full items-center gap-3 border-b border-[var(--glass-1-border)] px-3.5 py-3 last:border-b-0";
  return onClick ? (
    <button type="button" onClick={onClick} className={`${base} transition duration-fast ease-out active:bg-[color-mix(in_srgb,var(--sky-400)_10%,transparent)]`}>
      {content}
    </button>
  ) : (
    <div className={base}>{content}</div>
  );
}

function ThemePage() {
  const { theme, setTheme } = useTheme();
  const options = [
    { value: "light" as const, label: "Light", Icon: SunIcon },
    { value: "dark" as const, label: "Dark", Icon: MoonIcon },
  ];
  return (
    <Section title="Theme">
      <div className="grid grid-cols-2 gap-2 p-3" role="radiogroup" aria-label="Theme">
        {options.map(({ value, label, Icon }) => {
          const selected = theme === value;
          return (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => setTheme(value)}
              className={`flex flex-col items-center gap-2 rounded-2xl border px-3 py-4 text-body font-medium transition duration-fast ease-out active:scale-[0.98] ${
                selected
                  ? "border-accent bg-[color-mix(in_srgb,var(--sky-400)_14%,transparent)] text-text-primary"
                  : "border-[var(--glass-1-border)] text-text-secondary"
              }`}
            >
              <Icon className="h-6 w-6" />
              {label}
            </button>
          );
        })}
      </div>
    </Section>
  );
}

function FeedbackPage({ onSent }: { onSent: () => void }) {
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const message = text.trim();
    if (!message) return;
    setSending(true);
    setError(null);
    const { error: insertError } = await supabase.from("feedback").insert({ message });
    setSending(false);
    if (insertError) {
      setError("Couldn't send that. Please try again.");
      return;
    }
    setDone(true);
    setText("");
  }

  if (done) {
    return (
      <div className="flex flex-col items-center gap-3 rounded-[1.25rem] border border-[var(--glass-1-border)] bg-[var(--bg-elevated)] p-6 text-center">
        <p className="text-body font-semibold text-text-primary">Thank you!</p>
        <p className="text-caption text-text-secondary">We read every message.</p>
        <button type="button" onClick={onSent} className="mt-1 rounded-full bg-accent-strong px-5 py-2.5 text-body font-semibold text-white active:scale-95">
          Done
        </button>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <label htmlFor="fb-text" className="px-2 text-[0.75rem] font-semibold text-text-tertiary">
        What would make Synthia better?
      </label>
      <textarea
        id="fb-text"
        rows={6}
        maxLength={2000}
        value={text}
        onChange={(event) => setText(event.target.value)}
        placeholder="Ideas, things you love, things that annoy you..."
        className="w-full resize-none rounded-[1.25rem] border border-[var(--glass-1-border)] bg-[var(--bg-elevated)] p-4 text-[1rem] text-text-primary placeholder:text-text-tertiary focus:outline-none focus:ring-2 focus:ring-accent/40"
      />
      {error && <p className="px-1 text-caption text-coral">{error}</p>}
      <button
        type="submit"
        disabled={sending || !text.trim()}
        className="flex items-center justify-center gap-2 rounded-full bg-accent-strong px-5 py-3.5 text-body font-semibold text-white transition duration-fast ease-out active:scale-[0.98] disabled:opacity-40"
      >
        <SendIcon className="h-4 w-4" />
        {sending ? "Sending..." : "Send feedback"}
      </button>
    </form>
  );
}

function SoonPage({ what }: { what: string }) {
  return (
    <div className="rounded-[1.25rem] border border-[var(--glass-1-border)] bg-[var(--bg-elevated)] p-6 text-center">
      <p className="text-body font-semibold text-text-primary">{what} are coming soon</p>
      <p className="mt-1 text-caption text-text-secondary">This page is set up and waiting for its options.</p>
    </div>
  );
}

export function ProfileScreen({ onBack, onReportProblem, onReportAvatar }: ProfileScreenProps) {
  const { user, signOut } = useAuth();
  const { theme } = useTheme();
  const [view, setView] = useState<View>("main");
  const profile = readUserProfile(user);
  const initial = (profile.name ?? user?.email ?? "?").charAt(0).toUpperCase();

  return (
    <div className="atmosphere isolate min-h-screen">
      <AppBackground />
      <header className="chrome-surface sticky top-0 z-10 border-b border-[var(--glass-1-border)] px-4 py-2.5">
        <div className="mx-auto flex max-w-xl items-center gap-2">
          <button
            type="button"
            onClick={view === "main" ? onBack : () => setView("main")}
            aria-label="Back"
            className="flex h-9 w-9 items-center justify-center rounded-full text-text-primary active:scale-90"
          >
            <BackIcon className="h-5 w-5" />
          </button>
          <h1 className="text-[1.0625rem] font-semibold tracking-tight text-text-primary">{PAGE_TITLES[view]}</h1>
        </div>
      </header>

      <main className="enter-rise mx-auto flex max-w-xl flex-col gap-6 px-4 pb-16 pt-6">
        {view === "main" && (
          <>
            <div className="flex flex-col items-center gap-2 text-center">
              <div className="flex h-20 w-20 items-center justify-center rounded-full bg-accent-strong text-[2rem] font-semibold text-white">
                {initial}
              </div>
              <p className="text-[1.25rem] font-semibold text-text-primary">{profile.name ?? "Your profile"}</p>
            </div>

            <Section title="Profile">
              <Row icon={MailIcon} label="Email" value={user?.email ?? ""} />
            </Section>

            <Section title="General">
              <Row icon={BellIcon} label="Notifications" onClick={() => setView("notifications")} />
              <Row icon={theme === "dark" ? MoonIcon : SunIcon} label="Appearance" onClick={() => setView("appearance")} />
              <Row icon={ChatIcon} label="Chat settings" onClick={() => setView("chat")} />
            </Section>

            <Section title="Support">
              <Row icon={FlagIcon} label="Report an avatar" onClick={onReportAvatar} />
              <Row icon={FlagIcon} label="My reports" onClick={() => setView("reports")} />
              <Row icon={ChatIcon} label="Report a problem" onClick={onReportProblem} />
              <Row icon={SendIcon} label="Send feedback" onClick={() => setView("feedback")} />
            </Section>

            <button
              type="button"
              onClick={() => void signOut().then(onBack)}
              className="flex items-center justify-center gap-2 rounded-full border border-[var(--glass-1-border)] bg-[var(--bg-elevated)] px-5 py-3.5 text-body font-semibold text-coral active:scale-[0.98]"
            >
              <LogOutIcon className="h-[1.1rem] w-[1.1rem]" />
              Sign out
            </button>
          </>
        )}
        {view === "appearance" && (
          <>
            <ThemePage />
            <Section title="Background">
              <div className="p-3">
                <AppBackgroundSetting />
              </div>
            </Section>
          </>
        )}
        {view === "reports" && <MyReportsPage />}
        {view === "feedback" && <FeedbackPage onSent={() => setView("main")} />}
        {view === "notifications" && <ProactiveSettingsPage />}
        {view === "chat" && <SoonPage what="Chat settings" />}
      </main>
    </div>
  );
}

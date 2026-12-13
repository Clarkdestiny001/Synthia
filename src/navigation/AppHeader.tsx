import { useT } from "../i18n";
import { SynthiaMark } from "../components/SynthiaMark";
import { ThemeToggle } from "../components/ThemeToggle";
import { UserAvatar } from "../components/UserAvatar";
import { UserIcon } from "../components/icons";
import { useAuth } from "../auth/AuthProvider";
import { readUserProfile } from "../lib/userProfile";

/** `overlay` is the Home look: a soft tinted bar with no hard edge, so it melts into the scene. */
export function AppHeader({ onOpenProfile, overlay = false }: { onOpenProfile: () => void; overlay?: boolean }) {
  const { t } = useT();
  const { user } = useAuth();
  const avatarUrl = readUserProfile(user).avatarUrl;
  return (
    <header
      className={`sticky top-0 z-10 px-4 sm:px-8 ${
        overlay ? "home-header py-3" : "chrome-surface border-b border-[var(--glass-1-border)] py-2.5"
      }`}
    >
      <div className="mx-auto flex max-w-3xl items-center justify-between">
        <div className="flex items-center gap-1.5">
          <SynthiaMark className={overlay ? "h-7 w-7" : "h-5 w-5"} />
          <span className={`font-semibold tracking-tight text-text-primary ${overlay ? "text-[1.35rem]" : "text-[1.0625rem]"}`}>
            Synthia
          </span>
        </div>
        <div className="flex items-center gap-1">
          <ThemeToggle />
          <button
            type="button"
            aria-label={t("nav.profile")}
            onClick={onOpenProfile}
            className="flex h-9 w-9 items-center justify-center rounded-full bg-[color-mix(in_srgb,var(--accent)_16%,transparent)] text-accent"
          >
            {avatarUrl ? <UserAvatar url={avatarUrl} className="h-9 w-9" /> : <UserIcon className="h-[18px] w-[18px]" />}
          </button>
        </div>
      </div>
    </header>
  );
}

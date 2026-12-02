import { SynthiaMark } from "../components/SynthiaMark";
import { ThemeToggle } from "../components/ThemeToggle";
import { UserIcon } from "../components/icons";

export function AppHeader({ onOpenProfile }: { onOpenProfile: () => void }) {
  return (
    <header className="chrome-surface sticky top-0 z-10 border-b border-[var(--glass-1-border)] px-4 py-2.5 sm:px-8">
      <div className="mx-auto flex max-w-3xl items-center justify-between">
        <div className="flex items-center gap-1.5">
          <SynthiaMark className="h-5 w-5" />
          <span className="text-[1.0625rem] font-semibold tracking-tight text-text-primary">
            Synthia
          </span>
        </div>
        <div className="flex items-center gap-1">
          <ThemeToggle />
          <button
            type="button"
            aria-label="Profile"
            onClick={onOpenProfile}
            className="flex h-9 w-9 items-center justify-center rounded-full bg-[color-mix(in_srgb,var(--sky-400)_16%,transparent)] text-accent-strong"
          >
            <UserIcon className="h-[18px] w-[18px]" />
          </button>
        </div>
      </div>
    </header>
  );
}

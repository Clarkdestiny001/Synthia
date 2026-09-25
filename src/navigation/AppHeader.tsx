import { UserIcon } from "../components/icons";

export function AppHeader() {
  return (
    <header className="chrome-surface sticky top-0 z-10 border-b border-[var(--glass-1-border)] px-4 py-3 sm:px-8">
      <div className="mx-auto flex max-w-3xl items-center justify-between">
        <span className="text-[1.125rem] font-semibold tracking-tight text-text-primary">
          Aether
        </span>
        <button
          type="button"
          aria-label="Profile"
          className="flex h-9 w-9 items-center justify-center rounded-full text-text-secondary transition duration-fast ease-out hover:text-text-primary"
        >
          <UserIcon className="h-5 w-5" />
        </button>
      </div>
    </header>
  );
}

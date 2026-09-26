import type { ComponentType, SVGProps } from "react";
import { ChatIcon, CompassIcon, HomeIcon, PlusIcon } from "../components/icons";

export type RouteKey = "home" | "discover" | "conversations" | "create";

interface Tab {
  key: RouteKey;
  label: string;
  Icon: ComponentType<SVGProps<SVGSVGElement>>;
}

const TABS: Tab[] = [
  { key: "home", label: "Home", Icon: HomeIcon },
  { key: "discover", label: "Discover", Icon: CompassIcon },
  { key: "conversations", label: "Chats", Icon: ChatIcon },
  { key: "create", label: "Create", Icon: PlusIcon },
];

interface BottomNavProps {
  active: RouteKey;
  onNavigate: (route: RouteKey) => void;
}

export function BottomNav({ active, onNavigate }: BottomNavProps) {
  return (
    <nav className="chrome-surface fixed inset-x-0 bottom-0 z-10 border-t border-[var(--glass-1-border)] px-2 pb-[env(safe-area-inset-bottom)]">
      <div className="mx-auto flex max-w-3xl items-center justify-around py-2">
        {TABS.map(({ key, label, Icon }) => {
          const isActive = key === active;
          return (
            <button
              key={key}
              type="button"
              onClick={() => onNavigate(key)}
              className={`flex flex-col items-center gap-0.5 rounded-xl px-4 py-1.5 text-[0.7rem] font-medium transition duration-fast ease-out active:scale-95 ${
                isActive ? "bg-accent/12 text-accent-strong" : "text-text-tertiary"
              }`}
            >
              <Icon className="h-5 w-5" />
              {label}
            </button>
          );
        })}
      </div>
    </nav>
  );
}

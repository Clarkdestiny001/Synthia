import type { ComponentType, SVGProps } from "react";
import { useT } from "../i18n";
import type { TranslationKey } from "../i18n";
import { ChatIcon, CompassIcon, CreateIcon, HomeIcon } from "../components/icons";

export type RouteKey = "home" | "discover" | "conversations" | "create";

interface Tab {
  key: RouteKey;
  labelKey: TranslationKey;
  Icon: ComponentType<SVGProps<SVGSVGElement> & { filled?: boolean }>;
}

const TABS: Tab[] = [
  { key: "home", labelKey: "nav.home", Icon: HomeIcon },
  { key: "discover", labelKey: "nav.discover", Icon: CompassIcon },
  { key: "conversations", labelKey: "nav.chats", Icon: ChatIcon },
  { key: "create", labelKey: "nav.create", Icon: CreateIcon },
];

interface BottomNavProps {
  active: RouteKey;
  onNavigate: (route: RouteKey) => void;
}

/** A floating pill that hovers above the bottom edge, clear of the home bar. */
export function BottomNav({ active, onNavigate }: BottomNavProps) {
  const { t } = useT();
  return (
    <nav
      aria-label={t("nav.main")}
      className="pointer-events-none fixed inset-x-0 bottom-0 z-10 px-4 pb-[max(0.75rem,calc(env(safe-area-inset-bottom)+0.375rem))]"
    >
      <div className="pointer-events-auto mx-auto flex max-w-sm items-center gap-1 rounded-[1.75rem] border border-[var(--glass-1-border)] bg-[var(--glass-1-bg-fallback)] p-1.5 shadow-[0_10px_30px_var(--shadow-color-strong)] backdrop-blur-xl">
        {TABS.map(({ key, labelKey, Icon }) => {
          const isActive = key === active;
          return (
            <button
              key={key}
              type="button"
              onClick={() => onNavigate(key)}
              aria-current={isActive ? "page" : undefined}
              className={`flex flex-1 flex-col items-center gap-0.5 rounded-[1.4rem] py-1.5 text-[0.68rem] font-medium transition duration-fast ease-out active:scale-95 ${
                isActive
                  ? "bg-[color-mix(in_srgb,var(--accent)_16%,transparent)] text-accent"
                  : "text-text-tertiary hover:text-text-primary"
              }`}
            >
              <Icon className="h-5 w-5" filled={isActive} />
              {t(labelKey)}
            </button>
          );
        })}
      </div>
    </nav>
  );
}

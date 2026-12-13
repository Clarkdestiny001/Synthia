import { useT } from "../i18n";
import { MoonIcon, SunIcon } from "./icons";
import { useTheme } from "../theme/ThemeProvider";

/** Switches between light and dark mode. The icon shows the mode you will get. */
export function ThemeToggle({ className = "" }: { className?: string }) {
  const { t } = useT();
  const { theme, toggleTheme } = useTheme();
  const label = theme === "light" ? t("app.theme.toDark") : t("app.theme.toLight");

  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={label}
      title={label}
      className={`flex h-9 w-9 items-center justify-center rounded-full text-text-secondary transition duration-fast ease-out hover:text-text-primary active:scale-90 ${className}`}
    >
      <span key={theme} className="ic-pop flex">
        {theme === "light" ? <MoonIcon className="h-[1.15rem] w-[1.15rem]" /> : <SunIcon className="h-[1.15rem] w-[1.15rem]" />}
      </span>
    </button>
  );
}

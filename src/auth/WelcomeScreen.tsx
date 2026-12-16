import { useT } from "../i18n";
import { AuthShell, GlowCheck, LogoTile, softEdges } from "./AuthParts";
import { ChevronRightIcon } from "../components/icons";

interface WelcomeScreenProps {
  onEnter: () => void;
}

/** Shown once, right after an email is verified. It asks for nothing: profile details come later, inside the app. */
export function WelcomeScreen({ onEnter }: WelcomeScreenProps) {
  const { t } = useT();
  return (
    <AuthShell>
      <div className="flex w-full max-w-sm flex-1 flex-col items-center px-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-[max(1.25rem,env(safe-area-inset-top))]">
        <GlowCheck />

        <div className="auth-rise relative flex min-h-0 flex-1 items-center justify-center py-3" style={{ animationDelay: "0.25s" }}>
          <img
            src="/auth/character.webp"
            alt=""
            draggable={false}
            className="auth-float max-h-[clamp(13rem,38dvh,21rem)] w-auto select-none object-contain"
            style={softEdges("84%")}
          />
        </div>

        <div className="auth-rise flex w-full flex-col items-center gap-4 pt-3 text-center" style={{ animationDelay: "0.4s" }}>
          <div className="flex flex-col gap-0.5">
            <h1 className="text-[1.75rem] font-extrabold leading-tight tracking-tight">{t("auth.welcome.title")}</h1>
            <p className="text-[1rem] text-[#b9b6ea]">{t("auth.welcome.subtitle")}</p>
          </div>
          <button
            type="button"
            onClick={onEnter}
            className="flex w-full max-w-[20rem] items-center justify-center gap-1.5 rounded-full bg-gradient-to-b from-[#7b4dff] to-[#5a2ee0] px-6 py-3 text-[1rem] font-semibold text-white shadow-[0_8px_24px_rgba(106,64,240,0.55)] ring-1 ring-white/15 transition active:scale-[0.98]"
          >
            {t("auth.welcome.cta")}
            <ChevronRightIcon className="h-4 w-4 rtl:rotate-180" />
          </button>
          <div className="flex flex-col items-center gap-1.5 pt-2 opacity-90">
            <LogoTile size="sm" />
            <p className="text-[0.78rem] text-[#a9a6dc]">{t("auth.tagline")}</p>
          </div>
        </div>
      </div>
    </AuthShell>
  );
}

import { useT } from "../i18n";
import { AuthShell, GlowCheck, LogoTile } from "./AuthParts";
import { ChevronRightIcon } from "../components/icons";

interface WelcomeScreenProps {
  onEnter: () => void;
}

/** Shown once, right after an email is verified. It asks for nothing: profile details come later, inside the app. */
export function WelcomeScreen({ onEnter }: WelcomeScreenProps) {
  const { t } = useT();
  return (
    <AuthShell tone="dark">
      <div aria-hidden="true" className="auth-sky" />
      <div aria-hidden="true" className="auth-stars" />
      <div aria-hidden="true" className="auth-stars-2" />

      <div className="relative flex w-full max-w-sm flex-1 flex-col items-center px-6 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-[max(1.25rem,env(safe-area-inset-top))]">
        <header className="auth-rise flex items-center justify-center gap-2.5">
          <LogoTile />
          <span className="text-[1.75rem] font-extrabold leading-none tracking-tight">Synthia</span>
        </header>

        <div className="mt-3">
          <GlowCheck />
        </div>

        {/* The picture takes whatever height is left, so the page never has dead space. */}
        <div className="auth-rise relative flex min-h-0 w-full flex-1 items-center justify-center py-2" style={{ animationDelay: "0.25s" }}>
          <span aria-hidden="true" className="auth-orbit h-[78%] w-[150%] max-w-none" style={{ top: "11%" }} />
          <span
            aria-hidden="true"
            className="absolute inset-x-[14%] inset-y-[10%] rounded-full bg-[radial-gradient(closest-side,rgba(124,77,255,0.45),rgba(124,77,255,0))] blur-xl"
          />
          <img
            src="/auth/welcome.webp"
            alt=""
            draggable={false}
            className="auth-float relative max-h-full w-auto select-none object-contain"
            style={{
              maxHeight: "clamp(11rem, 36dvh, 20rem)",
              marginRight: "1.1rem",
              WebkitMaskImage: "linear-gradient(to bottom, #000 78%, transparent 100%)",
              maskImage: "linear-gradient(to bottom, #000 78%, transparent 100%)",
            }}
          />
        </div>

        <div className="auth-rise flex w-full flex-col items-center gap-4 pt-1 text-center" style={{ animationDelay: "0.4s" }}>
          <div className="flex flex-col gap-0.5">
            <h1 className="text-[1.9rem] font-extrabold leading-tight tracking-tight">{t("auth.welcome.title")}</h1>
            <p className="text-[1rem] text-[#c3b8ff]">{t("auth.welcome.subtitle")}</p>
          </div>
          <button
            type="button"
            onClick={onEnter}
            className="flex w-full max-w-[17.5rem] items-center justify-center gap-3 rounded-full bg-gradient-to-b from-[#7b4dff] to-[#5a2ee0] py-2.5 ps-6 pe-3 text-[1.05rem] font-semibold text-white shadow-[0_8px_28px_rgba(124,77,255,0.6)] ring-1 ring-white/20 transition active:scale-[0.98]"
          >
            {t("auth.welcome.cta")}
            <span className="flex h-8 w-8 items-center justify-center rounded-full border border-white/50">
              <ChevronRightIcon className="h-4 w-4 rtl:rotate-180" />
            </span>
          </button>
          <div className="flex items-center justify-center gap-3 pt-1 opacity-90">
            <LogoTile size="sm" />
            <span aria-hidden="true" className="h-6 w-px bg-white/25" />
            <p className="text-[0.85rem] text-[#c3b8ff]">{t("auth.tagline")}</p>
          </div>
        </div>
      </div>
    </AuthShell>
  );
}

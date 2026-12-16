import { useEffect, type CSSProperties, type ReactNode } from "react";
import "../styles/auth-motion.css";
import { SparkIcon } from "./authIcons";

/** The sign-up, verify and welcome pages always use Synthia's midnight navy and purple, whatever theme the app uses. */
const NAVY = "#0a0c3d";

export function AuthShell({ children, className = "" }: { children: ReactNode; className?: string }) {
  // The phone's status bar and the page edge take their colour from the page, not from this component, so set both
  // while an auth page is open and put them back afterwards.
  useEffect(() => {
    const root = document.documentElement;
    const previousBackground = root.style.backgroundColor;
    root.style.backgroundColor = NAVY;
    let meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    const created = !meta;
    if (!meta) {
      meta = document.createElement("meta");
      meta.name = "theme-color";
      document.head.appendChild(meta);
    }
    const previousColor = meta.getAttribute("content");
    meta.setAttribute("content", NAVY);
    return () => {
      root.style.backgroundColor = previousBackground;
      if (created) meta?.remove();
      else if (previousColor === null) meta?.removeAttribute("content");
      else meta?.setAttribute("content", previousColor);
    };
  }, []);

  return (
    <div
      className={`relative flex min-h-dvh flex-col items-center overflow-x-hidden text-white ${className}`}
      style={{
        background:
          "radial-gradient(90% 42% at 50% 0%, #1d1583 0%, rgba(29,21,131,0) 72%), radial-gradient(70% 38% at 100% 100%, #2b1685 0%, rgba(43,22,133,0) 68%), #0a0c3d",
      }}
    >
      {children}
    </div>
  );
}

/** Fades the artwork's baked-in glow out on every side, so it melts into the page instead of ending in a box. */
export const softEdges = (bottomStart: string): CSSProperties => {
  const mask = `linear-gradient(to right, transparent, black 16%, black 84%, transparent), linear-gradient(to bottom, transparent, black 10%, black ${bottomStart}, transparent)`;
  return { maskImage: mask, WebkitMaskImage: mask, maskComposite: "intersect", WebkitMaskComposite: "source-in" };
};

/** The supplied S logo on a small light tile, so its dark top stays readable on navy. The logo itself is untouched. */
export function LogoTile({ size = "md" }: { size?: "sm" | "md" }) {
  const box = size === "sm" ? "h-9 w-9 rounded-[0.7rem]" : "h-11 w-11 rounded-[0.9rem]";
  const img = size === "sm" ? "h-5" : "h-7";
  return (
    <span className={`inline-flex ${box} items-center justify-center bg-gradient-to-br from-[#f3f0ff] to-[#cfc6ff] shadow-[0_0_22px_rgba(124,77,255,0.5)]`}>
      <img src="/auth/logo.webp" alt="" draggable={false} className={`${img} w-auto select-none`} />
    </span>
  );
}

function Twinkle({ className, delay }: { className: string; delay: string }) {
  return <SparkIcon className={`auth-twinkle absolute h-3 w-3 text-[#b9a6ff] ${className}`} style={{ animationDelay: delay } as CSSProperties} />;
}

/**
 * The supplied envelope artwork. It "opens" by splitting the one picture in two: the front pocket settles first,
 * then the flap and letter rise out of it. At rest the two halves line up into the original picture.
 */
export function OpeningEnvelope() {
  return (
    <div className="relative mx-auto aspect-[420/382] w-[min(13.5rem,58vw)]">
      <span
        aria-hidden="true"
        className="auth-glow absolute inset-[6%] rounded-full bg-[radial-gradient(closest-side,rgba(139,92,246,0.55),rgba(139,92,246,0))] blur-xl"
      />
      <img
        src="/auth/envelope.webp"
        alt=""
        draggable={false}
        className="auth-letter absolute inset-0 h-full w-full select-none"
        style={{ clipPath: "inset(0 0 47% 0)" }}
      />
      <img
        src="/auth/envelope.webp"
        alt=""
        draggable={false}
        className="auth-settle absolute inset-0 h-full w-full select-none"
        style={{ clipPath: "inset(53% 0 0 0)" }}
      />
      {/* A ring that leaves the confirmation badge, twice, as the page arrives. */}
      <span
        aria-hidden="true"
        className="auth-ping pointer-events-none absolute h-14 w-14 rounded-full border-2 border-[#d9ccff]"
        style={{ left: "76.7%", top: "71%", opacity: 0 }}
      />
      <Twinkle className="start-[8%] top-[10%]" delay="0s" />
      <Twinkle className="end-[6%] top-[4%]" delay="0.9s" />
      <Twinkle className="start-[2%] top-[62%]" delay="1.7s" />
    </div>
  );
}

/** The supplied checkmark artwork: it pops in, a ring leaves it, and it glows softly. */
export function GlowCheck() {
  return (
    <div className="relative mx-auto aspect-[340/249] w-[min(10.5rem,46vw)]">
      <span
        aria-hidden="true"
        className="auth-glow absolute inset-[14%] rounded-full bg-[radial-gradient(closest-side,rgba(139,92,246,0.6),rgba(139,92,246,0))] blur-xl"
      />
      <img src="/auth/check.webp" alt="" draggable={false} className="auth-check-in absolute inset-0 h-full w-full select-none" />
      <span
        aria-hidden="true"
        className="auth-ping pointer-events-none absolute h-[4.5rem] w-[4.5rem] rounded-full border-2 border-[#d9ccff]"
        style={{ left: "50%", top: "50%", opacity: 0 }}
      />
    </div>
  );
}

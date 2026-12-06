import { useState } from "react";
import { CHARACTER_PORTRAIT_ART } from "../assets/portraits";

export type PortraitMotif = "spark" | "chevron" | "star" | "moon" | "leaf";

interface CharacterPortraitProps {
  /** Character id — looks up bespoke local artwork when one exists. */
  id?: string;
  name: string;
  hue: number;
  motif: PortraitMotif;
  /** When real uploaded/generated character art exists, pass its URL — everything else is skipped. */
  imageUrl?: string;
  /** "fill" stretches to the parent's full size with no rounding of its own, for cards where the portrait IS the card background. */
  size?: "sm" | "md" | "lg" | "xl" | "hero" | "fill";
  className?: string;
}

const DIMENSIONS: Record<NonNullable<CharacterPortraitProps["size"]>, string> = {
  sm: "h-14 w-12",
  md: "h-20 w-16",
  lg: "h-28 w-24",
  xl: "h-40 w-32",
  hero: "h-56 w-44",
  fill: "h-full w-full",
};

const MOTIF_PATHS: Record<PortraitMotif, string> = {
  spark: "M12 4v4M12 16v4M4 12h4M16 12h4",
  chevron: "M9 6l5 6-5 6",
  star: "M12 4l1.8 4.6L18 10l-4.2 1.4L12 16l-1.8-4.6L6 10l4.2-1.4Z",
  moon: "M15 4a8 8 0 1 0 5 13.5A8.5 8.5 0 0 1 15 4Z",
  leaf: "M6 18C6 10 12 5 19 5c0 7-5 13-13 13Zm0 0c1-3 3-5 6-6",
};

/**
 * Character portrait tile. Resolution order:
 *   1. `imageUrl` — real uploaded/generated art, once that pipeline exists.
 *   2. Bespoke local illustration from the CHARACTER_PORTRAIT_ART registry,
 *      matched by `id` — this is what Aria, Kestrel, Nova, Sable and Wren use today.
 *   3. Generic tinted silhouette fallback, so a brand-new character (no art yet)
 *      still renders something reasonable instead of breaking.
 * Nothing about how this component is called needs to change when real
 * portraits arrive — only the registry (or the imageUrl on the character) does.
 */
export function CharacterPortrait({
  id,
  name,
  hue,
  motif,
  imageUrl,
  size = "md",
  className = "",
}: CharacterPortraitProps) {
  // If a picture cannot be loaded, fall back to the drawn art or the silhouette instead of a broken image.
  const [imageBroken, setImageBroken] = useState(false);
  const dims = DIMENSIONS[size];
  const rounding = size === "fill" ? "" : "rounded-lg";

  if (imageUrl && !imageBroken) {
    return (
      <div className={`${dims} overflow-hidden ${rounding} ${className}`}>
        <img src={imageUrl} alt={name} className="h-full w-full object-cover" onError={() => setImageBroken(true)} />
      </div>
    );
  }

  const Art = id ? CHARACTER_PORTRAIT_ART[id] : undefined;

  if (Art) {
    return (
      <div
        className={`${dims} overflow-hidden ${rounding} ${className}`}
        role="img"
        aria-label={name}
      >
        <Art className="h-full w-full" preserveAspectRatio="xMidYMid slice" />
      </div>
    );
  }

  const tileFill = `hsl(${hue}, 42%, 91%)`;
  const bustFill = `hsl(${hue}, 40%, 62%)`;
  const badgeStroke = `hsl(${hue}, 35%, 38%)`;

  return (
    <div
      className={`${dims} overflow-hidden ${rounding} ${className}`}
      role="img"
      aria-label={name}
    >
      <svg viewBox="0 0 100 120" className="h-full w-full" preserveAspectRatio="xMidYMid slice">
        <rect width="100" height="120" rx="16" fill={tileFill} />
        <circle cx="50" cy="50" r="19" fill={bustFill} />
        <path d="M18 116c0-19 14-30 32-30s32 11 32 30Z" fill={bustFill} />
        <circle cx="76" cy="23" r="12" fill="white" fillOpacity="0.8" />
        <g
          transform="translate(70, 17)"
          stroke={badgeStroke}
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="none"
        >
          <path d={MOTIF_PATHS[motif]} />
        </g>
      </svg>
    </div>
  );
}

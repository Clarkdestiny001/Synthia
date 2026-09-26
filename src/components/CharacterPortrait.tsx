export type PortraitMotif = "spark" | "chevron" | "star" | "moon" | "leaf";

interface CharacterPortraitProps {
  name: string;
  hue: number;
  motif: PortraitMotif;
  /** When real character art exists, pass its URL and the SVG fallback is skipped. */
  imageUrl?: string;
  size?: "sm" | "md" | "lg" | "xl";
  className?: string;
}

const DIMENSIONS: Record<NonNullable<CharacterPortraitProps["size"]>, string> = {
  sm: "h-14 w-12",
  md: "h-20 w-16",
  lg: "h-28 w-24",
  xl: "h-40 w-32",
};

const MOTIF_PATHS: Record<PortraitMotif, string> = {
  spark: "M12 4v4M12 16v4M4 12h4M16 12h4",
  chevron: "M9 6l5 6-5 6",
  star: "M12 4l1.8 4.6L18 10l-4.2 1.4L12 16l-1.8-4.6L6 10l4.2-1.4Z",
  moon: "M15 4a8 8 0 1 0 5 13.5A8.5 8.5 0 0 1 15 4Z",
  leaf: "M6 18C6 10 12 5 19 5c0 7-5 13-13 13Zm0 0c1-3 3-5 6-6",
};

/**
 * Abstract, non-photographic portrait tile: a tinted background, a simple
 * bust silhouette, and a small personality-motif badge. Not meant to read
 * as a real face — meant to read as a distinct character, not a colored
 * initial. Pass `imageUrl` once real uploaded/generated character art
 * exists and this renders that instead, unchanged everywhere it's used.
 */
export function CharacterPortrait({
  name,
  hue,
  motif,
  imageUrl,
  size = "md",
  className = "",
}: CharacterPortraitProps) {
  const dims = DIMENSIONS[size];

  if (imageUrl) {
    return (
      <div className={`${dims} overflow-hidden rounded-lg ${className}`}>
        <img src={imageUrl} alt={name} className="h-full w-full object-cover" />
      </div>
    );
  }

  const tileFill = `hsl(${hue}, 42%, 91%)`;
  const bustFill = `hsl(${hue}, 40%, 62%)`;
  const badgeStroke = `hsl(${hue}, 35%, 38%)`;

  return (
    <div
      className={`${dims} overflow-hidden rounded-lg ${className}`}
      role="img"
      aria-label={name}
    >
      <svg viewBox="0 0 100 120" className="h-full w-full">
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

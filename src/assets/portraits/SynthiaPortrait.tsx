import type { SVGProps } from "react";

/**
 * Synthia, head of conduct. Sleek dark bob, level brows, a small knowing
 * smirk, a sharp navy blazer and a gold badge. Calm, and not to be crossed.
 */
export function SynthiaPortrait(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 100 120" {...props}>
      <rect width="100" height="120" rx="16" fill="hsl(215, 38%, 90%)" />
      <path d="M12 120c0-22 17-34 38-34s38 12 38 34Z" fill="hsl(222, 40%, 26%)" />
      <path d="M50 88 38 120h24Z" fill="#f4f6fb" />
      <path d="M38 88l12 14-6 18Zm24 0L50 102l6 18Z" fill="hsl(222, 40%, 20%)" />
      <rect x="43" y="68" width="14" height="18" rx="4" fill="#d9a77f" />
      <path
        d="M22 60c-4-24 8-42 28-42s32 18 28 42c-1 10-5 16-9 20 0-14-2-24-6-30-4 8-11 12-13 12s-9-4-13-12c-4 6-6 16-6 30-4-4-8-10-9-20Z"
        fill="#1d1b26"
      />
      <ellipse cx="50" cy="48" rx="18" ry="20" fill="#d9a77f" />
      <path d="M31 42c2-12 8-19 19-19s17 7 19 19c-5-5-12-8-19-8s-14 3-19 8Z" fill="#1d1b26" />
      <path d="M36 41h9M55 41h9" stroke="#1d1b26" strokeWidth="2" strokeLinecap="round" />
      <circle cx="41" cy="47" r="2.6" fill="#1d1b26" />
      <circle cx="59" cy="47" r="2.6" fill="#1d1b26" />
      <circle cx="41.9" cy="46" r="0.8" fill="#fff" />
      <circle cx="59.9" cy="46" r="0.8" fill="#fff" />
      <path d="M44 58c3 2 8 1.5 11-1.5" stroke="#8a4a35" strokeWidth="1.8" strokeLinecap="round" fill="none" />
      <circle cx="76" cy="23" r="12" fill="white" fillOpacity="0.9" />
      <path
        d="M76 14.5l2.2 5.1 5.5.5-4.2 3.6 1.3 5.4-4.8-2.9-4.8 2.9 1.3-5.4-4.2-3.6 5.5-.5Z"
        fill="hsl(42, 85%, 52%)"
        stroke="hsl(36, 70%, 38%)"
        strokeWidth="1"
        strokeLinejoin="round"
      />
    </svg>
  );
}

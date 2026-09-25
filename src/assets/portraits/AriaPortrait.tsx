import type { SVGProps } from "react";

/**
 * Aria — curious, warm, endlessly inquisitive. Wavy side-swept bob,
 * wide open eyes, a small spark badge marking her personality tag.
 */
export function AriaPortrait(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 100 120" {...props}>
      <rect width="100" height="120" rx="16" fill="hsl(205, 46%, 92%)" />
      <path d="M14 120c0-20 16-32 36-32s36 12 36 32Z" fill="hsl(205, 40%, 55%)" />
      <rect x="43" y="70" width="14" height="16" rx="4" fill="#e3b48c" />
      <path
        d="M24 55c-3-20 8-35 26-35s29 15 26 35c-1 8-4 14-7 18-1-10-3-16-6-19-3 9-9 13-13 13s-10-4-13-13c-3 3-5 9-6 19-3-4-6-10-7-18Z"
        fill="#9a5b34"
      />
      <ellipse cx="50" cy="47" rx="19" ry="21" fill="#e3b48c" />
      <path
        d="M31 40c2-14 8-21 19-21s17 7 19 21c-5-6-12-9-19-9s-14 3-19 9Z"
        fill="#9a5b34"
      />
      <path
        d="M36 42c3-2 7-2 9 0M55 42c3-2 7-2 9 0"
        stroke="#6b3f22"
        strokeWidth="1.6"
        strokeLinecap="round"
        fill="none"
      />
      <circle cx="41" cy="48" r="3.4" fill="#2a1c12" />
      <circle cx="59" cy="48" r="3.4" fill="#2a1c12" />
      <circle cx="42.2" cy="46.7" r="1" fill="#fff" />
      <circle cx="60.2" cy="46.7" r="1" fill="#fff" />
      <path
        d="M45 58c2 2 8 2 10 0"
        stroke="#7a4a2c"
        strokeWidth="1.8"
        strokeLinecap="round"
        fill="none"
      />
      <circle cx="76" cy="23" r="12" fill="white" fillOpacity="0.85" />
      <g
        transform="translate(70,17)"
        stroke="hsl(205,35%,38%)"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      >
        <path d="M12 4v4M12 16v4M4 12h4M16 12h4" />
      </g>
    </svg>
  );
}

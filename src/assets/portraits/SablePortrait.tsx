import type { SVGProps } from "react";

/**
 * Sable — calm and guarded, fiercely loyal once trusted. Long straight
 * hair partially veiling one side of her face, a level, watchful gaze.
 */
export function SablePortrait(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 100 120" {...props}>
      <rect width="100" height="120" rx="16" fill="hsl(222, 30%, 90%)" />
      <path d="M16 120c0-18 15-28 34-28s34 10 34 28Z" fill="hsl(222, 22%, 30%)" />
      <path
        d="M38 92c4 6 8 8 12 8s8-2 12-8v8c-4 4-8 6-12 6s-8-2-12-6Z"
        fill="hsl(222, 18%, 24%)"
      />
      <rect x="43" y="70" width="14" height="14" rx="3" fill="#d8b190" />
      <ellipse cx="50" cy="46" rx="18" ry="21" fill="#d8b190" />
      <path
        d="M29 100c-6-4-9-12-9-24 0-18 12-30 30-30s30 12 30 30c0 4 0 8-1 12l-6-2c1-10-2-19-9-24 1 8-1 16-6 21-1-14-6-22-14-22-1 10 2 18 7 24-8 1-15 6-19 13-1 1-2 2-3 2Z"
        fill="#1f2740"
      />
      <path
        d="M58 41c2-2 6-2 8 0"
        stroke="#151b2b"
        strokeWidth="1.6"
        strokeLinecap="round"
        fill="none"
      />
      <path d="M56 47h6" stroke="#151b2b" strokeWidth="2" strokeLinecap="round" />
      <path d="M45 58h10" stroke="#5c4530" strokeWidth="1.8" strokeLinecap="round" />
      <circle cx="76" cy="23" r="12" fill="white" fillOpacity="0.85" />
      <g
        transform="translate(70,17)"
        stroke="hsl(222,30%,32%)"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      >
        <path d="M15 4a8 8 0 1 0 5 13.5A8.5 8.5 0 0 1 15 4Z" />
      </g>
    </svg>
  );
}

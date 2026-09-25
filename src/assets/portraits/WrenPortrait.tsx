import type { SVGProps } from "react";

/**
 * Wren — gentle storyteller who remembers every detail. Soft wavy hair
 * with a leaf tucked behind one ear, warm half-closed eyes.
 */
export function WrenPortrait(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 100 120" {...props}>
      <rect width="100" height="120" rx="16" fill="hsl(150, 35%, 92%)" />
      <path d="M15 120c0-19 15-30 35-30s35 11 35 30Z" fill="hsl(150, 28%, 48%)" />
      <path
        d="M40 100c3 3 7 4 10 4s7-1 10-4v8H40Z"
        fill="hsl(150, 20%, 94%)"
      />
      <rect x="43" y="70" width="14" height="16" rx="4" fill="#e6bb92" />
      <ellipse cx="50" cy="47" rx="19" ry="21" fill="#e6bb92" />
      <path
        d="M27 48c-4-19 7-33 23-33s27 14 23 33c-2-5-3-9-4-13-3 5-8 8-12 8 3-4 4-9 3-14-4 1-8 4-10 8-2-4-6-7-10-8-1 5 0 10 3 14-4 0-9-3-12-8-1 4-2 8-4 13Z"
        fill="#8a5f34"
      />
      <path d="M70 38c4-2 8 0 9 4-4 2-8 0-9-4Z" fill="hsl(150,45%,42%)" />
      <path
        d="M37 41c2-1 6-1 8 0M55 41c2-1 6-1 8 0"
        stroke="#5c3f22"
        strokeWidth="1.4"
        strokeLinecap="round"
        fill="none"
      />
      <path
        d="M38 47c1.5 1.5 5 1.5 6.5 0M55.5 47c1.5 1.5 5 1.5 6.5 0"
        stroke="#3a281a"
        strokeWidth="1.8"
        strokeLinecap="round"
        fill="none"
      />
      <path
        d="M43 57c2 3 10 3 12 0"
        stroke="#6b4526"
        strokeWidth="1.8"
        strokeLinecap="round"
        fill="none"
      />
      <circle cx="76" cy="23" r="12" fill="white" fillOpacity="0.85" />
      <g
        transform="translate(70,17)"
        stroke="hsl(150,40%,32%)"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      >
        <path d="M6 18C6 10 12 5 19 5c0 7-5 13-13 13Zm0 0c1-3 3-5 6-6" />
      </g>
    </svg>
  );
}

import type { SVGProps } from "react";

/**
 * Kestrel — sharp-tongued, dry-witted. Angular undercut, an asymmetric
 * raised brow, and a smirk instead of a smile.
 */
export function KestrelPortrait(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 100 120" {...props}>
      <rect width="100" height="120" rx="16" fill="hsl(190, 40%, 91%)" />
      <path
        d="M16 120c0-19 6-26 12-30h44c6 4 12 11 12 30Z"
        fill="hsl(190, 28%, 30%)"
      />
      <path
        d="M38 108c4 3 8 4 12 4s8-1 12-4v10H38Z"
        fill="hsl(190, 15%, 92%)"
      />
      <rect x="43" y="68" width="14" height="16" rx="3" fill="#e0b48f" />
      <ellipse cx="50" cy="46" rx="18" ry="20" fill="#e0b48f" />
      <path
        d="M30 42c-1-15 7-24 20-24s21 9 20 24c-3-6-8-9-11-9l-3 6-6-6-6 6-3-6c-3 0-8 3-11 9Z"
        fill="#33404d"
      />
      <path d="M30 42c-2-3-3-7-2-11 2 2 5 3 8 3Z" fill="#33404d" />
      <path d="M70 42c2-3 3-7 2-11-2 2-5 3-8 3Z" fill="#33404d" />
      <path
        d="M35 39c3-3 8-3 10-1"
        stroke="#22282f"
        strokeWidth="1.6"
        strokeLinecap="round"
        fill="none"
      />
      <path
        d="M56 40c2-1 6-1 9 1"
        stroke="#22282f"
        strokeWidth="1.6"
        strokeLinecap="round"
        fill="none"
      />
      <path
        d="M39 46h4M58 46h4"
        stroke="#22282f"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <path
        d="M43 57c3 1 10 1 14-2"
        stroke="#5c3c26"
        strokeWidth="1.8"
        strokeLinecap="round"
        fill="none"
      />
      <circle cx="76" cy="23" r="12" fill="white" fillOpacity="0.85" />
      <g
        transform="translate(70,17)"
        stroke="hsl(190,35%,32%)"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      >
        <path d="M9 6l5 6-5 6" />
      </g>
    </svg>
  );
}

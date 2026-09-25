import type { SVGProps } from "react";

/**
 * Nova — playful explorer, turns every chat into an adventure.
 * Tousled wind-swept hair, a bright grin, a small star clip.
 */
export function NovaPortrait(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 100 120" {...props}>
      <rect width="100" height="120" rx="16" fill="hsl(38, 55%, 92%)" />
      <path d="M14 120c0-19 16-31 36-31s36 12 36 31Z" fill="hsl(38, 45%, 58%)" />
      <path d="M36 96l14 8 14-8v10H36Z" fill="hsl(38, 70%, 45%)" />
      <rect x="43" y="68" width="14" height="16" rx="3" fill="#e7bd93" />
      <ellipse cx="50" cy="46" rx="19" ry="21" fill="#e7bd93" />
      <path
        d="M28 45c-6-18 4-33 22-33s28 15 22 33c-2-4-4-6-7-7 1-5-1-10-5-12 0 4-3 7-6 8-1-4-4-7-8-7-1 4 0 8 2 11-4 0-8 2-11 5-3-3-6-2-9 2Z"
        fill="#a86a34"
      />
      <path d="M60 27l3-6 2 6-5 2Z" fill="#c9903f" />
      <path
        d="M37 40c2-2 6-2 8 0M55 40c2-2 6-2 8 0"
        stroke="#7a4a20"
        strokeWidth="1.6"
        strokeLinecap="round"
        fill="none"
      />
      <circle cx="41" cy="47" r="3.6" fill="#2a1c12" />
      <circle cx="59" cy="47" r="3.6" fill="#2a1c12" />
      <circle cx="42.3" cy="45.6" r="1.1" fill="#fff" />
      <circle cx="60.3" cy="45.6" r="1.1" fill="#fff" />
      <path
        d="M42 57c3 4 13 4 16 0"
        stroke="#7a4420"
        strokeWidth="2"
        strokeLinecap="round"
        fill="none"
      />
      <circle cx="76" cy="23" r="12" fill="white" fillOpacity="0.85" />
      <g
        transform="translate(70,17)"
        stroke="hsl(38,60%,38%)"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      >
        <path d="M12 4l1.8 4.6L18 10l-4.2 1.4L12 16l-1.8-4.6L6 10l4.2-1.4Z" />
      </g>
    </svg>
  );
}

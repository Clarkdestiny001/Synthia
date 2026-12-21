import type { ReactNode, SVGProps } from "react";
import "../styles/icon-motion.css";

/**
 * One icon family for the whole app: 24px grid, 2px rounded strokes.
 * Paths come from the Tabler and Lucide icon sets (free, MIT and ISC licenses).
 * The "ic-" class names are what icon-motion.css animates.
 */

interface IconProps extends SVGProps<SVGSVGElement> {
  /** Only the thumbs use this: solid when chosen. */
  filled?: boolean;
}

function Svg({ children, fill, ...props }: SVGProps<SVGSVGElement> & { children: ReactNode; fill?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill={fill ?? "none"}
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...props}
    >
      {children}
    </svg>
  );
}

export function HomeIcon({ filled: _filled, ...props }: IconProps) {
  return (
    <Svg {...props}>
      <path className="ic-roof" d="M5 12l-2 0l9 -9l9 9l-2 0" />
      <path className="ic-house" d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2 -2v-7" />
      <path className="ic-door" d="M9 21v-6a2 2 0 0 1 2 -2h2a2 2 0 0 1 2 2v6" />
    </Svg>
  );
}

export function CompassIcon({ filled: _filled, ...props }: IconProps) {
  return (
    <Svg {...props}>
      <circle cx="12" cy="12" r="10" />
      <polygon className="ic-play" points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76" />
    </Svg>
  );
}

export function ChatIcon({ filled: _filled, ...props }: IconProps) {
  return (
    <Svg {...props} style={{ overflow: "visible", ...props.style }}>
      <path
        className="ic-draw"
        pathLength={1}
        d="M2.992 16.342a2 2 0 0 1 .094 1.167l-1.065 3.29a1 1 0 0 0 1.236 1.168l3.413-.998a2 2 0 0 1 1.099.092 10 10 0 1 0-4.777-4.719"
      />
    </Svg>
  );
}

export function CreateIcon({ filled: _filled, ...props }: IconProps) {
  return (
    <Svg {...props}>
      <g className="ic-user">
        <path d="M8 7a4 4 0 1 0 8 0a4 4 0 0 0 -8 0" />
        <path d="M6 21v-2a4 4 0 0 1 4 -4h4" />
      </g>
      <g className="ic-plus">
        <path d="M16 19h6" />
        <path d="M19 16v6" />
      </g>
    </Svg>
  );
}

export function PlusIcon({ filled: _filled, ...props }: IconProps) {
  return (
    <Svg {...props}>
      <path d="M5 12h14" />
      <path d="M12 5v14" />
    </Svg>
  );
}

export function CloseIcon({ filled: _filled, ...props }: IconProps) {
  return (
    <Svg {...props}>
      <path d="M18 6 6 18" />
      <path d="m6 6 12 12" />
    </Svg>
  );
}

export function SendIcon({ filled: _filled, ...props }: IconProps) {
  return (
    <Svg {...props}>
      <path d="m5 12 7-7 7 7" />
      <path d="M12 19V5" />
    </Svg>
  );
}

export function BackIcon({ filled: _filled, className, ...props }: IconProps) {
  return (
    // Arrows that point "back" or "forward" mirror in right to left languages.
    <Svg {...props} className={`${className ?? ""} rtl:-scale-x-100`}>
      <path d="m15 18-6-6 6-6" />
    </Svg>
  );
}

export function ChevronRightIcon({ filled: _filled, className, ...props }: IconProps) {
  return (
    <Svg {...props} className={`${className ?? ""} rtl:-scale-x-100`}>
      <path d="m9 18 6-6-6-6" />
    </Svg>
  );
}

export function MoreIcon({ filled: _filled, ...props }: IconProps) {
  return (
    <Svg {...props}>
      <circle cx="12" cy="12" r="1" />
      <circle cx="12" cy="5" r="1" />
      <circle cx="12" cy="19" r="1" />
    </Svg>
  );
}

export function UserIcon({ filled: _filled, ...props }: IconProps) {
  return (
    <Svg {...props}>
      <path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2" />
      <circle cx="12" cy="7" r="4" />
    </Svg>
  );
}

export function CameraIcon({ filled: _filled, ...props }: IconProps) {
  return (
    <Svg {...props}>
      <path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z" />
      <circle cx="12" cy="13" r="3" />
    </Svg>
  );
}

export function ImageIcon({ filled: _filled, ...props }: IconProps) {
  return (
    <Svg {...props}>
      <rect width="18" height="18" x="3" y="3" rx="2" ry="2" />
      <circle cx="9" cy="9" r="2" />
      <path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21" />
    </Svg>
  );
}

export function FileIcon({ filled: _filled, ...props }: IconProps) {
  return (
    <Svg {...props}>
      <path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z" />
      <path d="M14 2v4a2 2 0 0 0 2 2h4" />
      <path d="M10 9H8" />
      <path d="M16 13H8" />
      <path d="M16 17H8" />
    </Svg>
  );
}

export function MailIcon({ filled: _filled, ...props }: IconProps) {
  return (
    <Svg {...props}>
      <rect width="20" height="16" x="2" y="4" rx="2" />
      <path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" />
    </Svg>
  );
}

export function SearchIcon({ filled: _filled, ...props }: IconProps) {
  return (
    <Svg {...props}>
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.5-3.5" />
    </Svg>
  );
}

export function BellIcon({ filled: _filled, ...props }: IconProps) {
  return (
    <Svg {...props}>
      <path d="M10 5a2 2 0 1 1 4 0 7 7 0 0 1 4 6v3a4 4 0 0 0 2 3H4a4 4 0 0 0 2-3v-3a7 7 0 0 1 4-6" />
      <path d="M9 17v1a3 3 0 0 0 6 0v-1" />
    </Svg>
  );
}

export function FlagIcon({ filled: _filled, ...props }: IconProps) {
  return (
    <Svg {...props}>
      <path d="M5 21V5" />
      <path d="M5 5h11l-2 4 2 4H5" />
    </Svg>
  );
}

export function LogOutIcon({ filled: _filled, ...props }: IconProps) {
  return (
    <Svg {...props}>
      <path d="M10 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4" />
      <path d="M16 8l4 4-4 4" />
      <path d="M20 12H9" />
    </Svg>
  );
}

export function SunIcon({ filled: _filled, ...props }: IconProps) {
  return (
    <Svg {...props}>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2" />
      <path d="M12 20v2" />
      <path d="m4.93 4.93 1.41 1.41" />
      <path d="m17.66 17.66 1.41 1.41" />
      <path d="M2 12h2" />
      <path d="M20 12h2" />
      <path d="m6.34 17.66-1.41 1.41" />
      <path d="m19.07 4.93-1.41 1.41" />
    </Svg>
  );
}

export function MoonIcon({ filled: _filled, ...props }: IconProps) {
  return (
    <Svg {...props}>
      <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
    </Svg>
  );
}

/** Synthia's service center icon: a shield with her badge star. */
export function ServiceIcon({ filled: _filled, ...props }: IconProps) {
  return (
    <Svg {...props}>
      <path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z" />
      <path d="m12 8.2 1.15 2.4 2.6.35-1.9 1.8.5 2.6L12 14.1l-2.35 1.25.5-2.6-1.9-1.8 2.6-.35z" />
    </Svg>
  );
}

export function CheckIcon({ filled: _filled, ...props }: IconProps) {
  return (
    <Svg {...props}>
      <path d="M20 6 9 17l-5-5" />
    </Svg>
  );
}

/* ---- Icons under every reply ------------------------------------------ */

export function CopyIcon({ filled: _filled, ...props }: IconProps) {
  return (
    <Svg {...props}>
      <path d="M4.012 16.737a2.005 2.005 0 0 1 -1.012 -1.737v-10c0 -1.1 .9 -2 2 -2h10c.75 0 1.158 .385 1.5 1" />
      <path
        className="ic-front-copy"
        d="M7 7m0 2.667a2.667 2.667 0 0 1 2.667 -2.667h8.666a2.667 2.667 0 0 1 2.667 2.667v8.666a2.667 2.667 0 0 1 -2.667 2.667h-8.666a2.667 2.667 0 0 1 -2.667 -2.667z"
      />
    </Svg>
  );
}

export function PlayIcon({ filled: _filled, ...props }: IconProps) {
  return (
    <Svg {...props}>
      <polygon className="ic-play" points="6 3 20 12 6 21 6 3" />
    </Svg>
  );
}

export function StopIcon({ filled: _filled, ...props }: IconProps) {
  return (
    <Svg {...props}>
      <rect x="6" y="6" width="12" height="12" rx="2" />
    </Svg>
  );
}

export function ThumbUpIcon({ filled, ...props }: IconProps) {
  return (
    <Svg {...props} fill={filled ? "currentColor" : "none"}>
      <g className="ic-like">
        <path d="M7 11v8a1 1 0 0 1 -1 1h-2a1 1 0 0 1 -1 -1v-7a1 1 0 0 1 1 -1h3a4 4 0 0 0 4 -4v-1a2 2 0 0 1 4 0v5h3a2 2 0 0 1 2 2l-1 5a2 3 0 0 1 -2 2h-7a3 3 0 0 1 -3 -3" />
      </g>
    </Svg>
  );
}

export function ThumbDownIcon({ filled, ...props }: IconProps) {
  return (
    <Svg {...props} fill={filled ? "currentColor" : "none"}>
      <g className="ic-down">
        <path d="M17 14V2" />
        <path d="M9 18.12 10 14H4.17a2 2 0 0 1-1.92-2.56l2.33-8A2 2 0 0 1 6.5 2H20a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-2.76a2 2 0 0 0-1.79 1.11L12 22a3.13 3.13 0 0 1-3-3.88Z" />
      </g>
    </Svg>
  );
}

export function ShareIcon({ filled: _filled, ...props }: IconProps) {
  return (
    <Svg {...props}>
      <g className="ic-lift">
        <path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8" />
        <path d="m16 6-4-4-4 4" />
        <path d="M12 2v13" />
      </g>
    </Svg>
  );
}

export function RetryIcon({ filled: _filled, ...props }: IconProps) {
  return (
    <Svg {...props}>
      <g className="ic-spin">
        <path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8" />
        <path d="M21 3v5h-5" />
      </g>
    </Svg>
  );
}

export function GlobeIcon({ filled: _filled, ...props }: IconProps) {
  return (
    <Svg {...props}>
      <circle cx="12" cy="12" r="10" />
      <path d="M2 12h20" />
      <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
    </Svg>
  );
}

/* ---- Code block toolbar ------------------------------------------------- */

export function DownloadIcon({ filled: _filled, ...props }: IconProps) {
  return (
    <Svg {...props}>
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
      <path d="m7 10 5 5 5-5" />
      <path d="M12 15V3" />
    </Svg>
  );
}

export function ListNumbersIcon({ filled: _filled, ...props }: IconProps) {
  return (
    <Svg {...props}>
      <path d="M11 6h9" />
      <path d="M11 12h9" />
      <path d="M12 18h8" />
      <path d="M4 16a2 2 0 1 1 4 0c0 .591-.5 1.318-1 2l-3 3h4" />
      <path d="M6 10V4l-2 2" />
    </Svg>
  );
}

export function WrapIcon({ filled: _filled, ...props }: IconProps) {
  return (
    <Svg {...props}>
      <path d="M3 6h18" />
      <path d="M3 12h15a3 3 0 1 1 0 6h-4" />
      <path d="m16 16-2 2 2 2" />
      <path d="M3 18h7" />
    </Svg>
  );
}

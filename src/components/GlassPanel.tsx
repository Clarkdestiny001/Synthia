import type { HTMLAttributes } from "react";

interface GlassPanelProps extends HTMLAttributes<HTMLDivElement> {
  level?: 1 | 2;
}

export function GlassPanel({ level = 1, className = "", children, ...props }: GlassPanelProps) {
  const glassClass = level === 2 ? "glass-2" : "glass-1";

  return (
    <div className={`${glassClass} p-4 sm:p-6 ${className}`} {...props}>
      {children}
    </div>
  );
}

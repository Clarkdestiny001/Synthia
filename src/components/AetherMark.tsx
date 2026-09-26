interface AetherMarkProps {
  className?: string;
}

export function AetherMark({ className = "" }: AetherMarkProps) {
  return (
    <svg viewBox="0 0 32 32" className={className} fill="none" aria-hidden="true">
      <circle cx="13" cy="16" r="9" stroke="var(--sky-600)" strokeWidth="1.6" />
      <circle cx="19" cy="16" r="9" stroke="var(--sky-400)" strokeWidth="1.6" />
    </svg>
  );
}

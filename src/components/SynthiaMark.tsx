interface SynthiaMarkProps {
  /** Sets the size of the whole mark, for example "h-7 w-7". */
  className?: string;
}

/**
 * The Synthia logo: the supplied S on a soft light tile, so its dark top stays readable
 * in both the light and the dark theme. The logo artwork itself is untouched.
 */
export function SynthiaMark({ className = "" }: SynthiaMarkProps) {
  return (
    <span
      aria-hidden="true"
      className={`inline-flex shrink-0 items-center justify-center rounded-[28%] bg-gradient-to-br from-[#f3f0ff] to-[#cfc6ff] ${className}`}
    >
      <img src="/auth/logo.webp" alt="" draggable={false} className="h-[66%] w-auto select-none" />
    </span>
  );
}

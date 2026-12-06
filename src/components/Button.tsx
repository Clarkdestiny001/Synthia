import type { ButtonHTMLAttributes } from "react";

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "secondary" | "ghost";
}

export function Button({ variant = "primary", className = "", ...props }: ButtonProps) {
  const base =
    "px-5 py-2.5 rounded-full text-body font-medium transition duration-fast ease-out active:scale-[0.97]";

  const styles =
    variant === "primary"
      ? "bg-accent-strong text-white hover:bg-accent-strong"
      : variant === "secondary"
      ? "bg-transparent text-text-primary border border-[var(--glass-1-border)] hover:bg-[var(--glass-1-bg)]"
      : "bg-transparent text-text-secondary px-3 hover:text-text-primary";

  return <button className={`${base} ${styles} ${className}`} {...props} />;
}

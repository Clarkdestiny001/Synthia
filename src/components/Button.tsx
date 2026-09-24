import type { ButtonHTMLAttributes } from "react";

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "secondary";
}

export function Button({ variant = "primary", className = "", ...props }: ButtonProps) {
  const base =
    "px-5 py-2.5 rounded-full text-body font-medium transition duration-fast ease-out active:scale-[0.97]";

  const styles =
    variant === "primary"
      ? "bg-accent text-white hover:bg-accent-strong"
      : "bg-transparent text-text-primary border border-[var(--glass-1-border)] hover:bg-[var(--glass-1-bg)]";

  return <button className={`${base} ${styles} ${className}`} {...props} />;
}

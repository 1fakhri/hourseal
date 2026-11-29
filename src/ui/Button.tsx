import type { ButtonHTMLAttributes } from "react";
import { cn } from "./cn";

export type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "ghost";
  size?: "md" | "lg";
  loading?: boolean;
};

const variants = {
  primary: "bg-accent text-accent-on border border-transparent hover:brightness-95",
  secondary: "bg-surface text-ink border border-line hover:bg-subtle",
  ghost: "bg-transparent text-accent-ink border border-transparent hover:bg-accent-wash",
} as const;

const sizes = {
  md: "min-h-12 px-5 text-[17px]",
  lg: "min-h-14 px-6 text-[17px]",
} as const;

export function Button({
  variant = "primary",
  size = "md",
  loading = false,
  disabled,
  className,
  children,
  type = "button",
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={cn(
        "relative inline-flex items-center justify-center gap-2 rounded-control font-medium",
        "transition-[transform,background-color,filter] duration-150 ease-out active:scale-[0.98]",
        "disabled:cursor-not-allowed disabled:opacity-55 disabled:active:scale-100",
        variants[variant],
        sizes[size],
        className,
      )}
      {...rest}
    >
      {children}
      {loading && (
        <span
          aria-hidden="true"
          className="gh-progress absolute inset-x-3 bottom-1.5 h-[3px] overflow-hidden rounded-full opacity-70"
        />
      )}
    </button>
  );
}

import type { ComponentProps } from "react";
import { cn } from "./cn";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";
export type ButtonSize = "sm" | "md" | "lg";
export type ButtonProps = ComponentProps<"button"> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
};

const variants = {
  primary: "bg-accent text-accent-on border border-transparent hover:brightness-95",
  secondary: "bg-surface text-ink border border-line hover:bg-subtle",
  // the quiet action: the same dark text as secondary, no border (accent-ink is for links only)
  ghost: "bg-transparent text-ink border border-transparent hover:bg-subtle",
  // destructive confirm only (inside a dialog): white on red-700 is 6.5:1 in both themes
  danger: "bg-[#b91c1c] text-white border border-transparent hover:brightness-110",
} as const;

const sizes = {
  // compact rows (Copy, Download beside a value): still a 48 px target, small text
  sm: "min-h-12 px-4 text-small",
  md: "min-h-12 px-5 text-[17px]",
  lg: "min-h-14 px-6 text-[17px]",
} as const;

/** The button look, for links that act as buttons (see ButtonLink). */
export function buttonClass({ variant = "primary", size = "md" }: { variant?: ButtonVariant; size?: ButtonSize } = {}) {
  return cn(
    "relative inline-flex items-center justify-center gap-2 rounded-control font-medium",
    "transition-[transform,background-color,filter] duration-150 ease-out active:scale-[0.98]",
    variants[variant],
    sizes[size],
  );
}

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
        buttonClass({ variant, size }),
        "disabled:cursor-not-allowed disabled:opacity-55 disabled:active:scale-100",
        // dark: a faded accent fill reads as a live button; a waiting primary is a plain grey slab (loading keeps the accent)
        variant === "primary" && disabled && !loading && "dark:disabled:bg-subtle dark:disabled:text-ink-secondary dark:disabled:opacity-100 dark:disabled:border-line",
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

import type { ComponentProps } from "react";
import { cn } from "./cn";

/**
 * primary: ink fill (one per screen). secondary: a 1.5 px ink outline. ghost: the text action (brand, no box).
 * danger: the destructive confirm, inside a dialog only.
 */
export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";
/** sm: a 48 px compact row action; md and lg: the 52 px button */
export type ButtonSize = "sm" | "md" | "lg";
export type ButtonProps = ComponentProps<"button"> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
};

const variants = {
  primary: "btn-primary",
  secondary: "btn-secondary",
  ghost: "btn-text",
  danger: "btn-danger",
} as const;

/**
 * The button look (handoff "Buttons"), also for links that act as buttons (ButtonLink). Height 52, radius 10, Mukta 600
 * 17, a 10 px gap to an optional 20 px Phosphor icon. Labels say the action, never an arrow glyph.
 */
export function buttonClass({ variant = "primary", size = "md" }: { variant?: ButtonVariant; size?: ButtonSize } = {}) {
  return cn("btn", variants[variant], size === "sm" && "btn-sm");
}

/**
 * A button. A disabled primary reads as waiting (ink outline): put the reason under it with ButtonHint. `loading` keeps
 * the fill and shows a thin progress line (no spinner).
 */
export function Button({ variant = "primary", size = "md", loading = false, disabled, className, children, type = "button", ...rest }: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      data-variant={variant}
      className={cn(buttonClass({ variant, size }), className)}
      {...rest}
    >
      {children}
      {loading && <span aria-hidden="true" className="gh-progress absolute inset-x-3 bottom-1.5 h-[3px] overflow-hidden rounded-full opacity-70" />}
    </button>
  );
}

/** The reason a primary is waiting ("Choose one to continue"), right under it (taste-6 ruling 7). Link it with aria-describedby. */
export function ButtonHint({ id, children }: { id?: string; children: React.ReactNode }) {
  return (
    <p id={id} className="btn-hint">
      {children}
    </p>
  );
}

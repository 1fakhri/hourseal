import type { ComponentProps } from "react";
import { cn } from "./cn";

/**
 * The v3 buttons (build/mockups-v3/hourseal.css): primary is the petrol fill, the one accent per screen; ink is the
 * black fill; quiet is the canvas fill (Back, a second action); line is a 1 px line-2 outline; text is a link-like
 * action with no box; danger is the destructive confirm, inside a dialog only.
 */
export type ButtonVariant = "primary" | "ink" | "quiet" | "line" | "text" | "danger";
/** sm 40 px, md 52 px, lg 60 px; at 720 px and under nothing is shorter than 48 px */
export type ButtonSize = "sm" | "md" | "lg";
export type ButtonProps = ComponentProps<"button"> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
};

const variants = {
  primary: "btn btn-primary",
  ink: "btn btn-ink",
  quiet: "btn btn-quiet",
  line: "btn btn-line",
  text: "textbtn",
  danger: "btn btn-danger",
} as const;

/**
 * The button look, also for links that act as buttons (ButtonLink). Pill, Mona Sans 600, a 10 px gap to an optional
 * 20 px icon (ui/Icon). Labels say the action, never an arrow glyph.
 */
export function buttonClass({ variant = "primary", size = "md" }: { variant?: ButtonVariant; size?: ButtonSize } = {}) {
  return cn(variants[variant], variant !== "text" && size === "sm" && "btn-sm", variant !== "text" && size === "lg" && "btn-lg");
}

/**
 * A button. A disabled primary reads as waiting: put the reason under it with ButtonHint. `loading` keeps the fill
 * and shows a thin progress line (no spinner).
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

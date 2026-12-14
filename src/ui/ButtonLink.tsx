import Link, { type LinkProps } from "next/link";
import type { AnchorHTMLAttributes, ComponentProps } from "react";
import { buttonClass, type ButtonSize, type ButtonVariant } from "./Button";
import { cn } from "./cn";

type Common = { variant?: ButtonVariant; size?: ButtonSize; className?: string };

/** An in-app link that looks like a button (navigation stays a link for assistive tech). */
export function ButtonLink({
  variant = "primary",
  size,
  className,
  ...rest
}: Common & LinkProps<string> & Omit<AnchorHTMLAttributes<HTMLAnchorElement>, keyof LinkProps<string>>) {
  return <Link data-variant={variant} className={cn(buttonClass({ variant, size }), className)} {...rest} />;
}

/** An external or tel: link that looks like a button. */
export function ButtonAnchor({ variant = "primary", size, className, ...rest }: Common & ComponentProps<"a">) {
  return <a data-variant={variant} className={cn(buttonClass({ variant, size }), className)} {...rest} />;
}

/** A text link (v3 `.link`: ink, a 1 px line-2 underline 4 px down, ink on hover), at least 48 px tall when it stands alone. */
export function TextLink({ className, standalone = false, ...rest }: LinkProps<string> & Omit<AnchorHTMLAttributes<HTMLAnchorElement>, keyof LinkProps<string>> & { standalone?: boolean }) {
  return <Link className={cn("link", standalone && "inline-flex min-h-12 items-center", className)} {...rest} />;
}

import Link, { type LinkProps } from "next/link";
import type { AnchorHTMLAttributes, ComponentProps } from "react";
import { buttonClass, type ButtonSize, type ButtonVariant } from "./Button";
import { cn } from "./cn";

type Common = { variant?: ButtonVariant; size?: ButtonSize; className?: string };

/** An in-app link that looks like a button (navigation stays a link for assistive tech). */
export function ButtonLink({
  variant,
  size,
  className,
  ...rest
}: Common & LinkProps<string> & Omit<AnchorHTMLAttributes<HTMLAnchorElement>, keyof LinkProps<string>>) {
  return <Link className={cn(buttonClass({ variant, size }), className)} {...rest} />;
}

/** An external or tel: link that looks like a button. */
export function ButtonAnchor({ variant, size, className, ...rest }: Common & ComponentProps<"a">) {
  return <a className={cn(buttonClass({ variant, size }), className)} {...rest} />;
}

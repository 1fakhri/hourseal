import type { HTMLAttributes } from "react";
import { cn } from "./cn";

/**
 * A block of information. v2 has no generic boxes: information sits on the ground, set off by space and one 1 px rule
 * above it.
 */
export function Panel({ className, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("border-t border-line pt-6", className)} {...rest} />;
}

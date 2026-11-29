import type { HTMLAttributes } from "react";
import { cn } from "./cn";

export function Panel({ className, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn("rounded-panel border border-line bg-surface p-5 md:p-6", className)}
      {...rest}
    />
  );
}

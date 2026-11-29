import type { HTMLAttributes } from "react";
import { cn } from "@/ui/cn";

/** Page width: "content" (1120 px) for wide pages, "task" (640 px) for one-column task screens. */
export function Container({
  width = "content",
  className,
  ...rest
}: HTMLAttributes<HTMLDivElement> & { width?: "content" | "task" }) {
  return (
    <div
      className={cn(
        "mx-auto w-full px-5 md:px-8",
        width === "content" ? "max-w-[1184px]" : "max-w-[704px]",
        className,
      )}
      {...rest}
    />
  );
}

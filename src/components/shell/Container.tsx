import type { HTMLAttributes } from "react";
import { cn } from "@/ui/cn";

/**
 * The one wrap (handoff "Grid and spacing"): max 1120 px plus the side pad (20 px, 40 px from 1080), centred, so the
 * header, the subbar and the content share one left edge at every width. `task`: a 640 px reading column inside the
 * same wrap, left-aligned to that edge (never centred on its own). `className` and the rest go on the content box.
 */
export function Container({ width = "content", className, ...rest }: HTMLAttributes<HTMLDivElement> & { width?: "content" | "task" }) {
  if (width === "task")
    return (
      <div className="hs-wrap">
        <div className={cn("max-w-[640px]", className)} {...rest} />
      </div>
    );
  return <div className={cn("hs-wrap", className)} {...rest} />;
}

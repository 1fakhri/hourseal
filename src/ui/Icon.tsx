import { ICONS, type IconName } from "./icons";
import { cn } from "./cn";

export type { IconName };

/**
 * One of HourSeal's own icons (ui/icons.ts): 20 px inline, 16 px small; stroke 1.75, round, in the text's colour.
 * Decorative (aria-hidden) unless `label` names it, for an icon that carries meaning on its own.
 */
export function Icon({ name, size = 20, label, className }: { name: IconName; size?: 16 | 20; label?: string; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      focusable="false"
      className={cn("icon", size === 16 && "icon-sm", className)}
      {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}
    >
      {ICONS[name].map((s, i) =>
        s.el === "path" ? (
          <path key={i} d={s.d} />
        ) : s.el === "rect" ? (
          <rect key={i} x={s.x} y={s.y} width={s.width} height={s.height} rx={s.rx} />
        ) : (
          <circle key={i} cx={s.cx} cy={s.cy} r={s.r} />
        ),
      )}
    </svg>
  );
}

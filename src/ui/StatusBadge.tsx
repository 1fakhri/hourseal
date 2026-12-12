import { CheckCircle, WarningOctagon, Question, Info } from "@phosphor-icons/react/dist/ssr";
import { cn } from "./cn";

export type Status = "ok" | "mismatch" | "needs-check" | "info";

const config = {
  ok: { Icon: CheckCircle, cls: "text-ok" },
  mismatch: { Icon: WarningOctagon, cls: "text-red" },
  "needs-check": { Icon: Question, cls: "text-needs" },
  info: { Icon: Info, cls: "text-ink-2" },
} as const;

/** A status in words with its icon, in the status's ink: information, never a pill or a tinted box (never colour alone). */
export function StatusBadge({ status, label, className }: { status: Status; label: string; className?: string }) {
  const { Icon, cls } = config[status];
  return (
    <span data-status={status} className={cn("status", cls, className)}>
      <Icon weight="regular" aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}

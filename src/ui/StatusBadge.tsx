import { CheckCircle, WarningOctagon, Question, Info } from "@phosphor-icons/react/dist/ssr";
import { cn } from "./cn";

export type Status = "ok" | "mismatch" | "needs-check" | "info";

const config = {
  ok: { Icon: CheckCircle, cls: "bg-ok-wash text-ok" },
  mismatch: { Icon: WarningOctagon, cls: "bg-mismatch-wash text-mismatch" },
  "needs-check": { Icon: Question, cls: "bg-check-wash text-check" },
  info: { Icon: Info, cls: "bg-info-wash text-info" },
} as const;

export function StatusBadge({ status, label }: { status: Status; label: string }) {
  const { Icon, cls } = config[status];
  return (
    <span
      data-status={status}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-small font-medium select-none",
        cls,
      )}
    >
      <Icon size={20} weight="regular" aria-hidden="true" className="shrink-0" />
      <span>{label}</span>
    </span>
  );
}

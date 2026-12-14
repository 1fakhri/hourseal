"use client";
import { t } from "@/i18n";
import type { CaseFileRow } from "@/lib/case/caseFile";
import { useAsideMode } from "@/components/app/AppShell";
import { Icon } from "@/ui/Icon";
import { cn } from "@/ui/cn";

/**
 * The case file (design-direction-v3 §4): a flat well with a summary list, label in ink-3 over the value, where it came
 * from in small; a pending row in ink-3. In the pane (from 1181 px) an `aside` named by its title; in the disclosure
 * below 1180 px, the closed "Case details" summary and the same rows.
 */
export function CaseFile({ title, note, rows }: { title: string; note?: string; rows: CaseFileRow[] }) {
  const mode = useAsideMode();
  const list = (
    <dl className="kv">
      {rows.map((r) => (
        <div key={r.label}>
          <dt>{r.label}</dt>
          {r.value === null ? (
            <dd className="pending">{r.source}</dd>
          ) : (
            <dd>
              {/* a value that needs the user is red (check-mismatch.html: the amounts in red, where they came from in ink-3) */}
              <span className={cn(r.mono ? "mono" : !r.plain && "num", r.flag && "flag")}>{r.value}</span>
              {r.source && <span className="src">{r.source}</span>}
            </dd>
          )}
        </div>
      ))}
    </dl>
  );
  if (mode === "disclosure")
    return (
      <>
        <summary>
          {/* the disclosure has one name on every screen ("Case details") */}
          {t.shell.caseFile.summary}
          {note && <span>{note}</span>}
          <Icon name="down" />
        </summary>
        {list}
      </>
    );
  return (
    <aside className="casefile" aria-label={title}>
      <h2>
        {title} {note && <span>{note}</span>}
      </h2>
      {list}
    </aside>
  );
}

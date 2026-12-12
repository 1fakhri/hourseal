"use client";
// Indonesia's first-hour action, at parity with India's "Say this first" (UI gate 2, M14): the IASC report, a filled
// Open IASC, the 60-minute warning, and a Filed check per form (a done flag each, `iascFiled`). Done only once every
// form is filed; the home and the report pass the same count (iascFormCount / the rendered forms, fix round 1).
import { useState } from "react";
import {
  ArrowSquareOut,
  Check,
  CheckCircle,
} from "@phosphor-icons/react/dist/ssr";
import { fmt, t } from "@/i18n";
import { iascAllFiled, toggleFiled } from "@/lib/case/due";
import type { LocalCase } from "@/lib/store/db";
import type { CaseUpdate } from "./CaseFrame";
import { useGoldenHour } from "./GoldenHourClock";
import { Button } from "@/ui/Button";
import { ButtonAnchor } from "@/ui/ButtonLink";
import { cn } from "@/ui/cn";

const h = t.caseHome;

export function IascPanel({
  c,
  update,
  forms,
  phoneBar = false,
}: {
  c: LocalCase;
  update?: CaseUpdate;
  /** the case's IASC form count; undefined while it loads (no Filed checks yet, never "Reported") */
  forms: number | undefined;
  /** the page's sticky bar holds "Open the IASC website" on phones (the report, U6 item 3): this one is secondary there */
  phoneBar?: boolean;
}) {
  // the same per-second phase as the clock above it, so the title and the clock never disagree
  const { now, g } = useGoldenHour(c);
  const after = now > 0 && g.phase === "after";
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState(false);
  const filed = c.iascFiled ?? [];
  const all = iascAllFiled(filed, forms);

  async function mark(n: number) {
    if (!update) return;
    setBusy(true);
    setSaveError(false);
    try {
      await update({ ...c, iascFiled: toggleFiled(c.iascFiled, n) });
    } catch {
      setSaveError(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      aria-labelledby="iasc-title"
      data-filed={all ? "all" : filed.some((n) => !forms || n <= forms) ? "some" : "none"}
      className="flex flex-col gap-5 border-t border-line pt-6"
    >
      <div className="flex flex-col gap-1">
        <h2 id="iasc-title" className="flex items-center gap-2">
          {all && <CheckCircle size={26} weight="fill" aria-hidden="true" className="shrink-0 text-ok" />}
          {all ? h.iasc.titleFiled : after ? h.iasc.titleAfter : h.iasc.title}
        </h2>
        <p className="text-ink-2">{h.iasc.body}</p>
        {!all && <p className="mt-1 font-medium text-ink">{after ? h.iasc.timerAfter : h.iasc.timer}</p>}
      </div>
      <div className="flex flex-col gap-3">
        {/* one filled action per phone screen (U6 fix round 1, Minor 1): while the sticky bar holds it, this twin is secondary
            below md */}
        <ButtonAnchor
          href="https://iasc.ojk.go.id"
          target="_blank"
          rel="noopener noreferrer"
          variant={all ? "secondary" : "primary"}
          size="lg"
          className={cn("w-full sm:w-auto sm:self-start", phoneBar && !all && "max-md:hidden")}
        >
          {h.iasc.cta}
          <ArrowSquareOut size={20} aria-hidden="true" />
          <span className="sr-only">({h.iasc.external})</span>
        </ButtonAnchor>
        {phoneBar && !all && (
          <ButtonAnchor href="https://iasc.ojk.go.id" target="_blank" rel="noopener noreferrer" variant="secondary" size="lg" className="w-full md:hidden">
            {h.iasc.cta}
            <ArrowSquareOut size={20} aria-hidden="true" />
            <span className="sr-only">({h.iasc.external})</span>
          </ButtonAnchor>
        )}
        {/* a Filed check per form, on their own row */}
        {update && !!forms && (
          <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
            {Array.from({ length: forms }, (_, i) => i + 1).map((n) => {
              const on = filed.includes(n);
              return (
                <Button
                  key={n}
                  variant="secondary"
                  size="lg"
                  aria-pressed={on}
                  disabled={busy}
                  className="w-full sm:w-auto"
                  onClick={() => void mark(n)}
                >
                  {on && <Check size={20} weight="bold" aria-hidden="true" />}
                  {forms > 1
                    ? fmt(on ? h.iasc.filedN : h.iasc.markFiledN, { n })
                    : on
                      ? h.iasc.filed
                      : h.iasc.markFiled}
                </Button>
              );
            })}
          </div>
        )}
      </div>
      {saveError && (
        <p role="alert" className="text-small font-medium text-red">
          {h.saveError}
        </p>
      )}
    </section>
  );
}

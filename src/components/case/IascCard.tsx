"use client";
// Indonesia's first-hour action, at parity with India's "Say this first" (UI gate 2, M14): on the case home the IASC
// panel (Open IASC, the 60-minute warning, a Filed check per form: a done flag each, `iascFiled`); on the report the
// forms part, a Filed check under each form (IascFiledToggle). Done only once every form is filed; the home and the
// report pass the same count (iascFormCount / the rendered forms, fix round 1).
import { useState } from "react";
import { fmt, t } from "@/i18n";
import { iascAllFiled, toggleFiled } from "@/lib/case/due";
import type { LocalCase } from "@/lib/store/db";
import type { CaseUpdate } from "./CaseFrame";
import { useGoldenHour } from "./GoldenHourDial";
import { SampleCall } from "./step";
import { Button } from "@/ui/Button";
import { ButtonAnchor } from "@/ui/ButtonLink";
import { cn } from "@/ui/cn";
import { Icon } from "@/ui/Icon";

const h = t.caseHome;

/** Marks form `n` filed or not (a done flag each, `iascFiled`), with its busy and save-error state. */
function useMarkFiled(c: LocalCase, update: CaseUpdate | undefined) {
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState(false);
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
  return { busy, saveError, mark };
}

/**
 * The report's IASC forms part (report-id.html): under each form, "I've filed form n" (or "I've filed it" for one form),
 * a text action that becomes "Filed form n" with the check (ink, never green). Once every form is filed the phone's bar
 * hands "Open the IASC website" back to Seal (ReportScreen).
 */
export function IascFiledToggle({ c, update, n, forms }: { c: LocalCase; update: CaseUpdate; n: number; forms: number }) {
  const { busy, saveError, mark } = useMarkFiled(c, update);
  const on = (c.iascFiled ?? []).includes(n);
  return (
    <div className="iasc-filed">
      <Button variant="text" aria-pressed={on} disabled={busy} onClick={() => void mark(n)}>
        {on && <Icon name="check" />}
        {forms > 1 ? fmt(on ? h.iasc.filedN : h.iasc.markFiledN, { n }) : on ? h.iasc.filed : h.iasc.markFiled}
      </Button>
      {saveError && (
        <p role="alert" className="save-error">
          {h.saveError}
        </p>
      )}
    </div>
  );
}

export function IascPanel({
  c,
  update,
  forms,
  phoneBar = false,
  website = true,
}: {
  c: LocalCase;
  update?: CaseUpdate;
  /** the case's IASC form count; undefined while it loads (no Filed checks yet, never "Reported") */
  forms: number | undefined;
  /** the page's sticky bar holds "Open the IASC website" on phones: this one is hidden there */
  phoneBar?: boolean;
  /** the website button here (the case home) */
  website?: boolean;
}) {
  // the same per-second phase as the clock above it, so the title and the clock never disagree
  const { now, g } = useGoldenHour(c);
  const after = now > 0 && g.phase === "after";
  const { busy, saveError, mark } = useMarkFiled(c, update);
  const filed = c.iascFiled ?? [];
  const all = iascAllFiled(filed, forms);

  return (
    // the case home's call-block well (v3 case-home.html), the same on the report until its own rebuild
    <section
      aria-labelledby="iasc-title"
      data-filed={all ? "all" : filed.some((n) => !forms || n <= forms) ? "some" : "none"}
      className="call-block"
    >
      <h2 id="iasc-title" className="app-h2 iasc-title">
        {all && <Icon name="check" className="text-ink" />}
        {all ? h.iasc.titleFiled : after ? h.iasc.titleAfter : h.iasc.title}
      </h2>
      <p className="iasc-body">{h.iasc.body}</p>
      {!all && <p className="iasc-timer">{after ? h.iasc.timerAfter : h.iasc.timer}</p>}
      {/* right over the website button, so it is on screen whenever the button is */}
      {!all && <SampleCall c={c} />}
      {(website || (update && !!forms)) && (
        <div className="call-row">
          {/* a line button: the screen's one petrol fill is the next step (the report's sticky bar holds the site on
              phones, U6 item 3, so it has no twin here there) */}
          {website && (
            <ButtonAnchor
              href="https://iasc.ojk.go.id"
              target="_blank"
              rel="noopener noreferrer"
              variant="line"
              size="lg"
              className={cn(phoneBar && !all && "max-md:hidden")}
            >
              {h.iasc.cta}
              <Icon name="external" size={16} />
              <span className="sr-only">({h.iasc.external})</span>
            </ButtonAnchor>
          )}
          {/* a Filed check per form: a text action each (a filed mark is a note, not the step's action) */}
          {update &&
            !!forms &&
            Array.from({ length: forms }, (_, i) => i + 1).map((n) => {
              const on = filed.includes(n);
              return (
                <Button key={n} variant="text" aria-pressed={on} disabled={busy} onClick={() => void mark(n)}>
                  {on && <Icon name="check" />}
                  {forms > 1 ? fmt(on ? h.iasc.filedN : h.iasc.markFiledN, { n }) : on ? h.iasc.filed : h.iasc.markFiled}
                </Button>
              );
            })}
        </div>
      )}
      {saveError && (
        <p role="alert" className="save-error">
          {h.saveError}
        </p>
      )}
    </section>
  );
}

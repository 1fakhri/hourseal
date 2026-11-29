// Deadlines for a case on the case home and My cases. The rules (24 h from the 1930 call, 3 working days
// from the payment) come from the India playbook; only the short labels live here.
import { fmt, t } from "@/i18n";
import { deadline } from "@/lib/playbooks/deadlines";
import { indiaPlaybook } from "@/lib/playbooks/in";
import type { DeadlineRule } from "@/lib/playbooks/types";
import type { LocalCase } from "@/lib/store/db";

export type DueItem = { id: string; text: string; due: string; overdue: boolean };

/** "17 h left" (rounded down), "59 min left", or "time's up". */
export function timeLeft(ms: number): string {
  if (ms <= 0) return t.due.timesUp;
  if (ms >= 3600_000) return fmt(t.due.hoursLeft, { n: Math.floor(ms / 3600_000) });
  return fmt(t.due.minLeft, { n: Math.max(1, Math.floor(ms / 60_000)) });
}

/** "Wed 2 Dec" in the case's zone. */
function dayLabel(d: Date, tz: string): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: tz, weekday: "short", day: "numeric", month: "short" })
    .format(d)
    .replace(",", "");
}

const rule = (id: string): DeadlineRule => {
  const r = indiaPlaybook.deadlines.find((d) => d.id === id);
  if (!r) throw new Error(`India playbook has no deadline ${id}`);
  return r.rule;
};

export function caseDeadlines(c: LocalCase, now: Date = new Date()): DueItem[] {
  const paidOrOpened = c.scamAt ?? c.openedAt;
  if (c.country === "id") {
    const due = deadline(paidOrOpened, { hours: 1 }, c.tz);
    const left = due.getTime() - now.getTime();
    return [
      {
        id: "iasc-1h",
        due: due.toISOString(),
        overdue: left <= 0,
        text: left <= 0 ? t.due.iascOver : fmt(t.due.iasc, { left: timeLeft(left) }),
      },
    ];
  }

  const portalRule = rule("portal-24h");
  const hours = "hours" in portalRule ? portalRule.hours : 24;
  const portalDue = deadline(c.calledAt ?? c.openedAt, portalRule, c.tz);
  const portalLeft = portalDue.getTime() - now.getTime();

  const bankRule = rule("bank-3wd");
  const days = "workingDays" in bankRule ? bankRule.workingDays : 3;
  const bankDue = deadline(paidOrOpened, bankRule, c.tz);
  const day = dayLabel(bankDue, c.tz);
  const bankOver = bankDue.getTime() <= now.getTime();

  return [
    {
      id: "portal-24h",
      due: portalDue.toISOString(),
      overdue: portalLeft <= 0,
      text: portalLeft <= 0 ? fmt(t.due.portalOver, { hours }) : fmt(t.due.portal, { hours, left: timeLeft(portalLeft) }),
    },
    {
      id: "bank-3wd",
      due: bankDue.toISOString(),
      overdue: bankOver,
      text: bankOver ? fmt(t.due.bankOver, { day }) : fmt(t.due.bank, { days, day }),
    },
  ];
}

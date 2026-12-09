// Deadlines for a case on the case home and My cases, as absolute times that only count down. The rules (24 h from
// the 1930 call, 3 working days from the payment) come from the India playbook; only the short labels live here.
import { fmt, t } from "@/i18n";
import { deadline } from "@/lib/playbooks/deadlines";
import { indiaPlaybook } from "@/lib/playbooks/in";
import type { DeadlineRule } from "@/lib/playbooks/types";
import type { LocalCase } from "@/lib/store/db";
import { formatClock, formatDayTime, formatDay, formatLeft, formatRelative } from "./format";

/**
 * `text` names the deadline ("Register on the portal by 7:05 PM tomorrow"); `left` is the countdown ("23 h 59 m left");
 * `note` explains where it counts from. `pending`: it has not started yet (the 1930 call is still to come).
 */
export type DueItem = { id: string; text: string; due: string; overdue: boolean; left?: string; note?: string; pending?: true };

/** "17 h 59 m left", "59 min left", or "time's up" (one format, see formatLeft). */
export const timeLeft = formatLeft;

const rule = (id: string): DeadlineRule => {
  const r = indiaPlaybook.deadlines.find((d) => d.id === id);
  if (!r) throw new Error(`India playbook has no deadline ${id}`);
  return r.rule;
};

/** The forms marked filed, 1-based, in order, without repeats. */
export function toggleFiled(filed: readonly number[] | undefined, n: number): number[] {
  const set = new Set(filed ?? []);
  if (set.has(n)) set.delete(n);
  else set.add(n);
  return [...set].sort((a, b) => a - b);
}

export function caseDeadlines(c: LocalCase, now: Date = new Date()): DueItem[] {
  const d = t.due;
  const paidOrOpened = c.scamAt ?? c.openedAt;
  if (c.country === "id") {
    const due = deadline(paidOrOpened, { hours: 1 }, c.tz);
    const left = due.getTime() - now.getTime();
    // marked filed (UI gate 2, M14): no countdown, the forms it covers
    const filed = c.iascFiled ?? [];
    if (filed.length) return [{ id: "iasc-1h", due: due.toISOString(), overdue: false, text: fmt(filed.length > 1 ? d.iascFiledMany : d.iascFiled, { list: filed.join(", ") }) }];
    return [
      left <= 0
        ? { id: "iasc-1h", due: due.toISOString(), overdue: true, text: d.iascOver }
        : { id: "iasc-1h", due: due.toISOString(), overdue: false, text: fmt(d.iasc, { when: formatRelative(due.toISOString(), c.tz, now) }), left: formatLeft(left) },
    ];
  }

  const portalRule = rule("portal-24h");
  const hours = "hours" in portalRule ? portalRule.hours : 24;
  let portal: DueItem;
  if (!c.calledAt) {
    // no countdown before the call: the 24 hours start when the user calls 1930
    const due = deadline(c.openedAt, portalRule, c.tz);
    portal = { id: "portal-24h", due: due.toISOString(), overdue: false, pending: true, text: fmt(d.portalPending, { hours }) };
  } else {
    const due = deadline(c.calledAt, portalRule, c.tz);
    const left = due.getTime() - now.getTime();
    const note = fmt(d.portalFrom, { hours, time: formatClock(c.calledAt, c.tz) });
    portal =
      left <= 0
        ? { id: "portal-24h", due: due.toISOString(), overdue: true, text: fmt(d.portalOver, { hours }), note }
        : { id: "portal-24h", due: due.toISOString(), overdue: false, text: fmt(d.portal, { when: formatRelative(due.toISOString(), c.tz, now) }), left: formatLeft(left), note };
  }

  const bankRule = rule("bank-3wd");
  const days = "workingDays" in bankRule ? bankRule.workingDays : 3;
  const bankDue = deadline(paidOrOpened, bankRule, c.tz).toISOString();
  const bankLeft = Date.parse(bankDue) - now.getTime();
  const bankNote = fmt(d.bankFrom, { days });
  const bank: DueItem =
    bankLeft <= 0
      ? { id: "bank-3wd", due: bankDue, overdue: true, text: fmt(d.bankOver, { day: formatDay(bankDue, c.tz) }), note: bankNote }
      : { id: "bank-3wd", due: bankDue, overdue: false, text: fmt(d.bank, { when: formatDayTime(bankDue, c.tz) }), left: formatLeft(bankLeft), note: bankNote };

  return [portal, bank];
}

// The report's case file pane. India (report-in.html), "What's due": the 1930 call, the portal's 24 hours (from the
// call), the bank letter's working days (from the payment) and the seal; the dates are the playbook's deadlines as the
// report rendered them. Indonesia (report-id.html), "Case file": each transfer and where it went, the total, the
// victim's bank, the IASC forms to file and the police. Pure.
import { fmt, t } from "@/i18n";
import { formatAmount, formatClock, formatClockId, formatDay, formatLeft, formatRelative } from "@/lib/case/format";
import type { ReviewField } from "@/lib/review/buildFields";
import type { CaseFileRow } from "@/lib/case/caseFile";
import { indiaPlaybook } from "@/lib/playbooks/in";
import type { RenderedPlaybook } from "@/lib/playbooks/types";
import type { LocalCase } from "@/lib/store/db";

const d = t.report.due;

const BANK_DAYS = (() => {
  const r = indiaPlaybook.deadlines.find((x) => x.id === "bank-3wd")?.rule;
  return r && "workingDays" in r ? r.workingDays : 3;
})();

const last4 = (v: string) => v.replace(/\D/g, "").slice(-4);

/** Indonesia's case file (report-id.html): Transfer n (amount; the scammer's bank and account, the time), the total, the
 *  victim's bank, the forms to file (one per scammer's account) and the police. `fields`: the confirmed fields. */
export function iascCaseFileRows(c: LocalCase, fields: ReviewField[], forms: number): CaseFileRow[] {
  const money = (v: string) => formatAmount(v, c.country);
  const of = (key: string) => fields.filter((f) => f.key === key && f.value.trim());
  const accounts = of("suspect.account");
  const banks = of("suspect.bank");
  const pays = of("payment.amount");
  const rows: CaseFileRow[] = pays.map((p, i) => {
    const at = of("payment.time").find((f) => f.payIdx === p.payIdx)?.value;
    const k = accounts.findIndex((a) => p.payIdx !== undefined && a.payIdxs?.includes(p.payIdx));
    const to = k >= 0 ? [banks[k]?.value, last4(accounts[k].value)].filter(Boolean).join(" ") : "";
    // in the forms' own style beside them ("21.41 WIB", as the form's Waktu Transfer writes it)
    const when = at ? formatClockId(at, c.tz) : "";
    return { label: fmt(d.transfer, { n: i + 1 }), value: money(p.value), source: to && when ? fmt(d.transferTo, { to, time: when }) : to || when || undefined };
  });
  if (pays.length > 1) {
    const total = pays.reduce((sum, p) => sum + (Number(p.value.replace(/[^\d.]/g, "")) || 0), 0);
    rows.push({ label: d.total, value: money(String(total)) });
  }
  const bank = of("victim.bank")[0]?.value;
  const acc = of("victim.account")[0]?.value;
  if (bank) rows.push({ label: d.bank, value: acc && last4(acc) ? fmt(d.bankEnding, { bank, last: last4(acc) }) : bank, plain: true });
  if (forms > 0) rows.push({ label: d.forms, value: fmt(d.formsToFile, { n: forms }), source: d.formsNote });
  rows.push({ label: d.police, value: d.policeNote, plain: true });
  return rows;
}

/**
 * India's "What's due". `now`: the clock (0 before it starts: no time left is shown yet). `bank`: the victim's bank as
 * confirmed ("Letter to Kotak Mahindra Bank"). `sealed`: the sealed pack's version, if any.
 */
export function reportDueRows(
  c: LocalCase,
  deadlines: RenderedPlaybook["deadlines"],
  { now, bank, sealed }: { now: number; bank?: string; sealed?: number },
): CaseFileRow[] {
  const seal: CaseFileRow = sealed ? { label: d.seal, value: fmt(d.sealed, { v: sealed }), plain: true } : { label: d.seal, value: d.sealNext, plain: true };
  const call: CaseFileRow = c.calledAt
    ? { label: d.call, value: fmt(d.called, { time: formatClock(c.calledAt, c.tz) }) }
    : { label: d.call, value: d.callNow, source: d.callNote };
  const rows: CaseFileRow[] = [call];
  for (const x of deadlines) {
    const left = now ? Date.parse(x.due) - now : 1;
    const over = !x.pending && left <= 0;
    if (x.id === "portal-24h") {
      rows.push(
        x.pending
          ? { label: d.portal, value: d.portalPending, plain: true }
          : { label: d.portal, value: fmt(d.by, { when: formatRelative(x.due, c.tz, now ? new Date(now) : undefined) }), source: over ? t.report.overdue : now ? formatLeft(left) : undefined, ...(over ? { flag: true } : {}) },
      );
    } else if (x.id === "bank-3wd") {
      rows.push({
        label: bank ? fmt(d.letterTo, { bank }) : d.letterToBank,
        value: fmt(d.by, { when: formatDay(x.due, c.tz) }),
        source: over ? t.report.overdue : fmt(d.workingDays, { days: BANK_DAYS }),
        ...(over ? { flag: true } : {}),
      });
    }
  }
  return [...rows, seal];
}

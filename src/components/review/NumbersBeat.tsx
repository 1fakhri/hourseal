"use client";
// Check, page 2, "Check the numbers" (build/mockups-v3 check-numbers.html): one table of what goes in the report, each
// value with where it came from and an Edit that opens it in place, then where the values came from beside the
// receipt itself. The action bar's primary confirms them ("Yes, these match my receipt"). A payment the AI left out,
// or one whose amount the chat does not state, is asked about in its own row, and the primary waits for the answer.
import { Fragment, useState, type ReactNode } from "react";
import { fmt, t } from "@/i18n";
import { LOOKALIKE_REASON } from "@/lib/review/buildFields";
import { amountSource, numberGroups, type MismatchItem, type NumberRow, type PayChoice } from "@/lib/review/beats";
import { formatMoney } from "@/lib/checks/crossChecks";
import { Button, ButtonHint } from "@/ui/Button";
import { cn } from "@/ui/cn";
import { Breakable } from "@/components/case/Breakable";
import { fmtNodes } from "@/ui/fmtNodes";
import { Choices, TwoWay, labelOf, valueClass, type BeatCtx } from "./Beats";
import { InlineEdit, MONO, displayValue, parseInput, showValue } from "./FieldEdit";
import { Resolved, type BarSlot } from "./MismatchBeat";
import { ReceiptShot } from "./ReceiptShot";

const r = t.review;
const n = r.numbers;

/** The OCR's own doubt, said plainly. */
const plainReason = (reason: string) => (reason === LOOKALIKE_REASON ? r.mismatch.hardToRead : reason);

/** flagged rows first, the rest in their order */
const flaggedFirst = (rows: NumberRow[]) => [...rows.filter((x) => x.flagged), ...rows.filter((x) => !x.flagged)];

/** Where a number came from, in words (the source line under its value). */
function sourceLine(row: NumberRow, confirmed: boolean): string {
  if (confirmed) return n.confirmedBy;
  if (row.edited) return n.edited;
  const s = row.field.source.kind;
  if (s === "receipt") return row.filled ? n.filled : n.read;
  if (s === "chat") return n.chat;
  return n.user;
}

/** "in-receipt.png", "a.png and b.png", "a.png, b.png and c.png" */
function joinNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return fmt(n.and, { a: names.slice(0, -1).join(", "), b: names.at(-1)! });
}

export function NumbersBody({
  rows,
  mismatches = [],
  allFromReceipt,
  done,
  ctx,
  onConfirm,
  onPay,
  onAmount,
  onMismatch,
  onDone,
  bar = (p) => p,
  notice,
}: {
  rows: NumberRow[];
  /** the differences answered on the last page: their values head the table, Edit goes back to them */
  mismatches?: MismatchItem[];
  /** every row is from the receipt and none is flagged: "Yes, these match my receipt" */
  allFromReceipt: boolean;
  done: boolean;
  ctx: BeatCtx;
  onConfirm: () => void;
  /** a payment the AI left out: the user's "Yes, it's mine" / "Not my payment" */
  onPay: (row: NumberRow, c: PayChoice) => void;
  /** a payment whose amount the chat does not state: the amount the user chose or typed */
  onAmount: (row: NumberRow, amount: string) => void;
  /** "Edit" on a difference: back to its question */
  onMismatch?: () => void;
  /** the numbers confirmed: the next page */
  onDone?: () => void;
  bar?: BarSlot;
  /** a line under the lead (the AI was busy) */
  notice?: ReactNode;
}) {
  const [fixing, setFixing] = useState<string | null>(null);
  // "Enter the amount" open for this row (its field id)
  const [typing, setTyping] = useState<string | null>(null);
  const fromChat = rows.some((x) => x.field.value.trim() && x.field.source.kind === "chat");
  const shown = rows.filter((x) => x.field.value.trim() || x.ask || x.pay);
  const empty = rows.filter((x) => !x.field.value.trim() && !x.ask && !x.pay);
  // transfers in their own groups when there are several (Indonesia: one per receipt)
  const groups = numberGroups(shown);
  const transfers = groups.transfers.map((g, i) => ({ title: fmt(r.transfer, { n: i + 1 }), rows: flaggedFirst(g.rows) }));
  // a payment still asked about holds the primary (it says why)
  const unpaid = rows.filter((x) => x.pay && x.pay.choice === null).length;
  const unsaid = rows.filter((x) => x.ask && x.ask.chosen === null && !x.ask.removed).length;
  const wait = unsaid ? r.gate.amount : unpaid ? r.gate.leftOut : null;

  const line = (row: NumberRow) => {
    const f = row.field;
    const removed = row.pay?.choice === "remove" || !!row.ask?.removed;
    const confirmed = done && !removed;
    const asking = (!!row.pay && row.pay.choice === null) || (!!row.ask && row.ask.chosen === null && !row.ask.removed);
    const noValue = !!row.ask && row.ask.chosen === null && !row.ask.removed;
    const label = labelOf(f, ctx.country);
    const value = displayValue(f, ctx.country, ctx.tz);
    const editable = !removed && !row.ask && fixing !== f.id;
    const sub = row.pay || row.ask || fixing === f.id;
    return (
      <Fragment key={f.id}>
        <tr data-field={f.id} className={cn(sub && "has-sub")}>
          <th scope="row">{label}</th>
          <td>
            {!noValue && (
              <span className={cn("v", valueClass(f.key), removed && "line-through decoration-1 text-ink-3", "max-[420px]:whitespace-normal! max-[420px]:[overflow-wrap:anywhere]!")}>
                {/* an identifier breaks after its @ . / - _ first, never leaving a lone letter */}
                {MONO.has(f.key) ? <Breakable value={value} /> : value}
              </span>
            )}
            {row.flagged && !confirmed && f.reason && (!(row.pay || row.ask) || asking) ? (
              <span className="src needs">{plainReason(f.reason)}</span>
            ) : removed ? (
              <span className="src">{n.removedNote}</span>
            ) : (
              <span className="src">{sourceLine(row, confirmed)}</span>
            )}
          </td>
          <td className="r">
            {editable && (
              <button type="button" className="edit" aria-label={fmt(n.fixLabel, { label })} onClick={() => setFixing(f.id)}>
                {n.fix}
              </button>
            )}
          </td>
        </tr>
        {sub && (
          <tr className="sub">
            <td colSpan={3}>
              {row.pay && (
                <TwoWay
                  label={fmt(n.choiceLabel, { value })}
                  value={row.pay.choice}
                  options={[
                    ["keep", n.keep],
                    ["remove", n.remove],
                  ]}
                  onChoose={(c) => onPay(row, c)}
                />
              )}
              {row.ask && (
                <Choices
                  label={n.amountChoiceLabel}
                  value={row.ask.removed ? "remove" : row.ask.chosen === null ? (typing === f.id ? "type" : null) : row.ask.choices.includes(row.ask.chosen) ? row.ask.chosen : "type"}
                  options={[
                    // each amount with where it comes from: "On your receipt" first when there is one, or the message
                    ...row.ask.choices.map((v, i): [string, ReactNode] => [
                      v,
                      <span key={v} className="flex min-w-0 flex-col items-start text-left">
                        <span className="num">{showValue("payment.amount", v, ctx.country, ctx.tz)}</span>
                        <span data-choice-from className="choice-hint [overflow-wrap:anywhere]">
                          {amountSource(row.ask!.from[i], v, ctx)}
                        </span>
                      </span>,
                    ]),
                    ["type", row.ask.chosen !== null && !row.ask.choices.includes(row.ask.chosen) ? <span className="num">{showValue("payment.amount", row.ask.chosen, ctx.country, ctx.tz)}</span> : n.enterAmount],
                    // a receipt backs it: the money went somewhere, so only how much is asked
                    ...(row.ask.backed ? [] : [["remove", n.remove] as [string, ReactNode]]),
                  ]}
                  onChoose={(v) => {
                    if (v === "type") return setTyping(f.id);
                    setTyping(null);
                    if (v === "remove") onPay(row, "remove");
                    else onAmount(row, v);
                  }}
                />
              )}
              {row.ask && typing === f.id && (
                <div className="pt-3">
                  <InlineEdit
                    f={f}
                    initial=""
                    label={n.enterAmount}
                    help={n.enterHelp}
                    country={ctx.country}
                    onSave={(raw) => {
                      const [v, err] = parseInput(f, raw, ctx.country, ctx.tz);
                      if (err !== null) return err;
                      setTyping(null);
                      onAmount(row, v);
                      return null;
                    }}
                    onCancel={() => setTyping(null)}
                  />
                </div>
              )}
              {fixing === f.id && (
                <InlineEdit
                  f={f}
                  initial={value}
                  country={ctx.country}
                  onSave={(raw) => {
                    const err = ctx.edit(f, raw);
                    if (!err) setFixing(null);
                    return err;
                  }}
                  onCancel={() => setFixing(null)}
                />
              )}
            </td>
          </tr>
        )}
      </Fragment>
    );
  };

  // the differences answered on the last page head the table: the value used and what the user chose
  const mismatchLine = (m: MismatchItem) => {
    const label = labelOf(m.field, ctx.country);
    const open = !m.chosen;
    const money = (v: string) => (m.kind === "amount" ? formatMoney(v, ctx.country) : showValue(m.field.key, v, ctx.country, ctx.tz));
    return (
      <tr key={m.key} data-field={m.field.id}>
        <th scope="row">{label}</th>
        <td>
          <span className={cn("v", valueClass(m.field.key), open && "flag")}>
            {open ? fmt(t.shell.caseFile.either, { a: money(m.receipt.value), b: money(m.chat.value) }) : displayValue(m.field, ctx.country, ctx.tz)}
          </span>
          <span className="src">{open ? t.shell.caseFile.source.disagree : <Resolved m={m} ctx={ctx} />}</span>
        </td>
        <td className="r">
          {onMismatch && (
            <button type="button" className="edit" aria-label={fmt(n.fixLabel, { label })} onClick={onMismatch}>
              {n.fix}
            </button>
          )}
        </td>
      </tr>
    );
  };

  const files = ctx.receipts.map((s) => ctx.names?.get(s.fileId)).filter((x): x is string => !!x);
  const where = fromChat ? n.whereMixed : mismatches.some((m) => m.chosen) ? n.whereChose : n.where;
  const waitId = "numbers-wait";

  return (
    <div className="check-q">
      <h1 className="app-h1">{n.title}</h1>
      <p className="app-lead">{fromChat ? n.leadMixed : allFromReceipt ? n.lead : n.leadFlagged}</p>
      {notice}
      <table className="hs-table">
        <thead>
          <tr>
            <th scope="col">{n.field}</th>
            <th scope="col">{n.value}</th>
            <th scope="col" className="r">
              <span className="sr-only">{n.fix}</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {mismatches.map(mismatchLine)}
          {(transfers.length ? groups.rest : flaggedFirst(shown)).map(line)}
        </tbody>
        {transfers.map((g) => (
          <tbody key={g.title}>
            <tr className="grp">
              <th scope="rowgroup" colSpan={3}>
                {g.title}
              </th>
            </tr>
            {g.rows.map(line)}
          </tbody>
        ))}
      </table>

      {empty.length > 0 && (
        <div className="hs-block">
          <h2 className="app-h2">{n.missingTitle}</h2>
          <p className="small mt-1">{n.missingLead}</p>
          <div className="mt-4 flex max-w-[480px] flex-col gap-6">
            {empty.map((row) => (
              <InlineEdit
                key={row.field.id}
                f={row.field}
                initial=""
                label={row.field.key === "victim.bank" ? r.bank.add : undefined}
                placeholder={row.field.key === "victim.bank" ? r.bank.placeholder[ctx.country] : undefined}
                country={ctx.country}
                focus={false}
                onSave={(raw) => ctx.edit(row.field, raw)}
              />
            ))}
          </div>
        </div>
      )}

      {ctx.receipts.length > 0 && (
        <div className="hs-block">
          <div className="numbers-src">
            <div className="flex flex-col gap-4">
              {ctx.receipts.map((s) => (
                <ReceiptShot key={s.fileId} slot={s} url={ctx.urls.get(s.fileId)} mode="whole" ring={false} />
              ))}
            </div>
            <div>
              <h2 className="app-h2">{n.whereTitle}</h2>
              <p className="small mt-1.5 text-[15px]">{fmtNodes(where, { files: <b className="font-[560] text-ink">{joinNames(files)}</b> })}</p>
            </div>
          </div>
        </div>
      )}

      {wait && <ButtonHint id={waitId}>{wait}</ButtonHint>}
      {bar(
        <Button
          disabled={!!wait}
          aria-describedby={wait ? waitId : undefined}
          onClick={() => {
            setFixing(null);
            if (!done) onConfirm();
            onDone?.();
          }}
        >
          {allFromReceipt ? n.confirm : n.confirmMixed}
        </Button>,
      )}
    </div>
  );
}

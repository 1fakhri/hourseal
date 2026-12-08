import type { ReactNode } from "react";
import { Chats, Receipt } from "@phosphor-icons/react/dist/ssr";
import { fmt, t } from "@/i18n";

const s = t.landing.still;
const r = t.review;

/**
 * A static, designed still of the Check screen for the landing hero (HTML/CSS, not a screenshot): beat 1, "One thing
 * doesn't match", as the demo shows it. The receipt's "Amount debited INR 49,999.00" row ringed beside the chat
 * message with ₹50,000 ringed, the product's own sentence and its two choices, then the two beats still to come.
 * Every sentence is the Check screen's own string (t.review), so the still can't drift from the product's words;
 * the values match public/demo.
 */
export function ReviewStill() {
  const receipt = "₹49,999";
  const chat = "₹50,000";
  return (
    <div role="img" aria-label={s.label} className="relative mx-auto w-full max-w-[460px] select-none">
      {/* a second sheet behind, for depth */}
      <div aria-hidden="true" className="absolute inset-x-6 -bottom-3 top-6 rounded-panel border border-line bg-surface" />
      <div aria-hidden="true" className="relative flex flex-col gap-3 rounded-panel border border-line bg-surface p-5 shadow-[var(--shadow-overlay)]">
        <div className="flex items-center justify-between gap-3">
          <span className="text-small font-semibold text-ink">{r.title}</span>
          <span className="text-caption text-ink-secondary">{fmt(r.stepsDone, { done: 0, total: 3 })}</span>
        </div>

        {/* beat 1, open: the mismatch */}
        <div className="flex flex-col gap-3 rounded-control border border-mismatch/35 p-3">
          <span className="flex items-center gap-2">
            <span className="mono grid size-6 place-items-center rounded-full bg-accent-wash text-caption font-semibold text-accent-ink">1</span>
            <span className="text-small font-semibold text-ink">{r.mismatch.title}</span>
          </span>
          <p className="text-small font-semibold text-ink">{fmt(r.mismatch.amountSaid, { receipt, chat })}</p>
          <div className="grid grid-cols-2 gap-2">
            <Side icon={<Receipt size={16} />} title={r.mismatch.receiptSide} value={receipt} choice={fmt(r.mismatch.useReceipt, { value: receipt })}>
              <div className="flex flex-col gap-1 rounded-[8px] border border-line bg-white px-2 py-2 text-caption text-[#1C1917]">
                <span className="text-[#57534E]">{s.receiptRow}</span>
                <span className="mono self-start rounded-[6px] px-1 font-semibold outline-2 outline-accent-ink">{s.receiptValue}</span>
              </div>
            </Side>
            <Side icon={<Chats size={16} />} title={r.mismatch.chatSide} value={chat} choice={fmt(r.mismatch.useChat, { value: chat })}>
              <div className="flex flex-col gap-1 rounded-[10px] rounded-tl-[4px] border border-line-strong/50 bg-paper px-2 py-2 text-caption text-ink">
                <span className="font-semibold">{s.sender}</span>
                <span>
                  {s.before}
                  <span className="rounded-[4px] px-0.5 font-semibold outline-2 outline-accent-ink">{chat}</span>
                  {s.after}
                </span>
              </div>
            </Side>
          </div>
        </div>

        {/* beats 2 and 3, folded until it's their turn */}
        {[r.numbers.title, r.suspects.title].map((title, i) => (
          <div key={title} className="flex items-center justify-between gap-2 rounded-control border border-line px-3 py-2">
            <span className="flex items-center gap-2">
              <span className="mono grid size-6 place-items-center rounded-full bg-subtle text-caption font-semibold text-ink-secondary">{i + 2}</span>
              <span className="text-small text-ink-secondary">{title}</span>
            </span>
            <span className="text-caption font-medium text-ink-secondary">{r.beat.next}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function Side({ icon, title, value, choice, children }: { icon: ReactNode; title: string; value: string; choice: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2 rounded-control border border-line bg-subtle/50 p-2">
      <span className="flex items-center justify-between gap-1 text-caption font-semibold text-ink-secondary">
        <span className="flex items-center gap-1">
          {icon}
          {title}
        </span>
        <span className="mono text-ink">{value}</span>
      </span>
      <div className="flex flex-1 flex-col">{children}</div>
      <span className="grid min-h-8 place-items-center rounded-[8px] border border-line-strong bg-surface px-1 text-center text-caption font-semibold text-ink">{choice}</span>
    </div>
  );
}

import { Check, Receipt, WarningOctagon } from "@phosphor-icons/react/dist/ssr";
import { t } from "@/i18n";

const s = t.landing.still;

/**
 * A static, designed still of the check screen for the landing hero (HTML/CSS, not a screenshot):
 * a source crop from the receipt with the amount highlighted; the amount field holds the RECEIPT value with the
 * chat's ₹50,000 as the other source and the checker's reason; the UTR row is confirmed by the user (the real
 * screen's confirm action); the scammer's UPI ID is the token the AI sees. Values match public/demo fixtures.
 */
export function ReviewStill() {
  return (
    <div role="img" aria-label={s.label} className="relative mx-auto w-full max-w-[460px] select-none">
      {/* a second sheet behind, for depth */}
      <div aria-hidden="true" className="absolute inset-x-6 -bottom-3 top-6 rounded-panel border border-line bg-surface" />
      <div
        aria-hidden="true"
        className="relative flex flex-col gap-4 rounded-panel border border-line bg-surface p-5 shadow-[var(--shadow-overlay)]"
      >
        <div className="flex items-center justify-between gap-3">
          <span className="text-small font-semibold text-ink">{s.heading}</span>
          <span className="text-caption text-ink-secondary">{s.progress}</span>
        </div>

        {/* source crop */}
        <div className="rounded-control border border-line bg-subtle p-3">
          <div className="mb-2 flex items-center gap-1.5 text-caption font-medium text-ink-secondary">
            <Receipt size={16} aria-hidden="true" />
            {s.source}
          </div>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-small">
            <dt className="text-ink-secondary">{s.paidTo}</dt>
            <dd className="font-medium text-ink">{s.payee}</dd>
            <dt className="text-ink-secondary">{s.amountLabel}</dt>
            <dd>
              <span className="mono -mx-1 rounded-[6px] bg-accent-wash px-1 font-semibold text-ink outline-2 outline-accent">
                {s.amount}
              </span>
            </dd>
            <dt className="text-ink-secondary">{s.refLabel}</dt>
            <dd className="mono text-ink">{s.ref}</dd>
          </dl>
        </div>

        {/* the mismatch, pinned on top of the fields */}
        <div className="rounded-control border border-mismatch/30 bg-mismatch-wash p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-col">
              <span className="text-caption text-ink-secondary">{s.fieldAmount}</span>
              <span className="flex items-baseline gap-2">
                <span className="mono text-[19px] font-semibold leading-7 text-ink">{s.fieldAmountValue}</span>
                <span className="rounded-full border border-line-strong/60 bg-surface px-2 text-caption font-medium text-ink-secondary">
                  {s.fieldAmountSource}
                </span>
              </span>
            </div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-surface px-2.5 py-1 text-caption font-semibold text-mismatch">
              <WarningOctagon size={16} aria-hidden="true" />
              {s.mismatch}
            </span>
          </div>
          <p className="mt-1 text-caption text-ink-secondary">
            {s.otherSource}: <span className="mono font-medium text-ink">{s.otherValue}</span>
          </p>
          <p className="mt-1 text-caption font-medium text-mismatch">{s.mismatchWhy}</p>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
          <div className="flex flex-col">
            <span className="text-caption text-ink-secondary">{s.fieldUtr}</span>
            <span className="mono text-small font-medium text-ink">{s.ref}</span>
          </div>
          <span className="inline-flex items-center gap-1.5 text-caption font-semibold text-ok">
            <Check size={16} weight="bold" aria-hidden="true" />
            {s.confirmed}
          </span>
        </div>

        <div className="flex flex-col gap-1 border-t border-line pt-3">
          <span className="text-caption text-ink-secondary">{s.fieldUpi}</span>
          <span className="text-small text-ink-secondary">
            {s.aiSees}{" "}
            <span className="mono rounded-[6px] border border-info/30 bg-info-wash px-1.5 py-0.5 text-caption font-semibold text-info">
              {s.token}
            </span>
          </span>
        </div>
      </div>
    </div>
  );
}

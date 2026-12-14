import type { HTMLAttributes, ReactNode } from "react";
import { Icon } from "@/ui/Icon";
import { cn } from "@/ui/cn";

export type ReceiptRow = { label: string; value: ReactNode; className?: string };

/**
 * The receipt artefact (build/mockups-v3 `receipt_in()`, `.receipt`): a payment app's slip, white, a 14 px radius, the
 * amount large over who it was paid to, then label/value rows. `amount` is a node so a PenRing can wrap it. Without
 * `amount` the slip is its rows only. `status` ("Payment successful") only when the receipt says so: the depicted
 * app's green is its own (data-artefact), never HourSeal's.
 */
export function ReceiptSlip({
  status,
  amount,
  paidTo,
  upi,
  rows,
  className,
  ...rest
}: {
  status?: string;
  amount?: ReactNode;
  paidTo?: ReactNode;
  /** the line under "Paid to": the UPI ID or the account */
  upi?: ReactNode;
  rows?: readonly ReceiptRow[];
} & HTMLAttributes<HTMLDivElement>) {
  return (
    <div data-artefact="" className={cn("receipt", className)} {...rest}>
      {amount !== undefined && (
        <div className="receipt-top">
          {status && (
            <>
              <span className="receipt-ok">
                <Icon name="check" size={16} />
                {status}
              </span>
              <br />
            </>
          )}
          <span className="receipt-amt num">{amount}</span>
          {paidTo && <p className="receipt-to">{paidTo}</p>}
          {upi && <p className="receipt-upi">{upi}</p>}
        </div>
      )}
      {rows && rows.length > 0 && (
        <div className="receipt-rows">
          {rows.map((r) => (
            <div key={r.label} className={r.className}>
              <span>{r.label}</span>
              <span>{r.value}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

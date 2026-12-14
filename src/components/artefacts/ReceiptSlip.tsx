import type { HTMLAttributes, ReactNode } from "react";
import { cn } from "@/ui/cn";

export type ReceiptRow = readonly [label: string, value: ReactNode];

/**
 * The receipt artefact (handoff "Receipt slip"): a payment-app slip in Roboto, flat on the table (no shadow), square
 * corners, a crisp torn edge top and bottom. One component everywhere: the full slip with its label/value rows, or
 * `crop` (the phone pair) with the head block only. `amount` is a node so a PenRing can wrap it. Without `amount` the
 * slip is its rows only (what "What the AI sees" shows of a receipt: no head block it could fake).
 */
export function ReceiptSlip({
  status = "Payment successful",
  amount,
  paidTo,
  sub,
  rows,
  crop = false,
  className,
  ...rest
}: {
  status?: string;
  amount?: ReactNode;
  paidTo?: ReactNode;
  /** the line under "Paid to": the UPI handle, or the date on a crop */
  sub?: ReactNode;
  rows?: readonly ReceiptRow[];
  crop?: boolean;
} & HTMLAttributes<HTMLDivElement>) {
  return (
    <div data-artefact="" className={cn("rcp", crop && "rcp-crop", className)} {...rest}>
      {amount !== undefined && (
        <div className="rcp-hd">
          <p className="rcp-ok">{status}</p>
          <p className="rcp-amt">{amount}</p>
          {paidTo && <p className="rcp-to">{paidTo}</p>}
          {sub && <p className="rcp-sub">{sub}</p>}
        </div>
      )}
      {!crop && rows && rows.length > 0 && (
        <dl className={cn("rcp-rows", amount === undefined && "rcp-rows-only")}>
          {rows.map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}

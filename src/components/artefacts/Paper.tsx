import type { HTMLAttributes, ReactNode } from "react";
import { CaseSeal } from "@/components/seal/CaseSeal";
import { cn } from "@/ui/cn";

/**
 * A paper document on the v3 A4 look (`.a4`, report-in.html): white, radius 3, the one paper shadow (--shadow-paper),
 * the sheet's own margins, its type a little smaller than the page's. On the report it sits on a canvas well
 * (`.a4-well`). Put the letter body in LetterText; `.a4-head` is the sheet's running head.
 */
export function Paper({ className, children, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div data-artefact="" className={cn("a4", className)} {...rest}>
      {children}
    </div>
  );
}

/**
 * The sheet's foot (sealed.html's stamped letter): a small note ("Full letter in the PDF") and, when the sheet is
 * sealed, the stamp in the bottom-right corner: the case seal pressed from the pack's hash at 104 px, in petrol (it
 * holds), turned -8°. The foot reserves the stamp's room, so it never covers the letter's text.
 */
export function PaperFoot({ note, stampHash }: { note: ReactNode; stampHash?: string }) {
  return (
    <div className="paper-foot">
      <p>{note}</p>
      {stampHash && <CaseSeal hash={stampHash} size={104} mode="holds" className="stamp" />}
    </div>
  );
}

/** A blank the user fills in by hand: an inline rule with its hint under it ("fill in after your 1930 call"). Never underscores. */
export function Blank({ hint }: { hint: string }) {
  return <span className="blank">{hint}</span>;
}

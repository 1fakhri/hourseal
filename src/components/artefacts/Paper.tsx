import type { HTMLAttributes, ReactNode } from "react";
import { Rosette } from "@/components/seal/Rosette";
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
 * The sheet's foot: a 14/20 note ("Full letter in the PDF") and, optionally, the 72 px stamp drawn from the pack's
 * hash, set in the bottom-right corner. The foot reserves the stamp's width, so it never covers text.
 */
export function PaperFoot({ note, stampHash }: { note: ReactNode; stampHash?: string }) {
  return (
    <div className="paper-foot">
      <p>{note}</p>
      {stampHash && <Rosette hash={stampHash} variant="stamp" size={72} className="stamp" />}
    </div>
  );
}

/** A blank the user fills in by hand: an inline rule with its hint under it ("fill in after your 1930 call"). Never underscores. */
export function Blank({ hint }: { hint: string }) {
  return <span className="blank">{hint}</span>;
}

"use client";
import { fmt, t } from "@/i18n";
import { Bubble, ChatColumn } from "@/components/artefacts/ChatColumn";
import { PenLink, PenRing, type RectOf } from "@/components/artefacts/PenMark";
import { ReceiptSlip } from "@/components/artefacts/ReceiptSlip";
import type { XY } from "@/components/artefacts/pen";
import type { LandingReceipt } from "@/lib/demo/landing";

const k = t.landing.catch;

/** From the receipt's ring, under the handwritten note, into the chat's ring (from 1080 px: side by side, note between). */
function wideRoute(rect: RectOf): XY[] | null {
  const a = rect("catch-r-lg");
  const b = rect("catch-c-lg");
  const n = rect("catch-note-lg");
  if (!a || !b || !n) return null;
  return [
    { x: a.right - 8, y: a.cy + 2 },
    { x: n.left - 4, y: n.bottom + 6 },
    { x: n.right - 10, y: n.bottom + 12 },
    { x: b.left + 6, y: b.cy + 1 },
  ];
}

/**
 * Under 1080 px the two crops sit side by side: out of the receipt's ring to the right, down the gap between the two
 * artefacts (never across the receipt's text), past the note's end, and into the chat's ring.
 */
function narrowRoute(rect: RectOf): XY[] | null {
  const a = rect("catch-r-sm");
  const b = rect("catch-c-sm");
  const n = rect("catch-note-sm");
  const r = rect("catch-rcp-sm");
  if (!a || !b || !n || !r) return null;
  const gap = r.right + 6;
  return [
    { x: a.right - 6, y: a.cy + 3 },
    { x: gap, y: a.bottom + 14 },
    { x: gap + 2, y: Math.max(b.cy - 10, a.bottom + 40) },
    { x: b.left + 5, y: b.cy + 1 },
  ];
}

/**
 * The landing's hero object (taste-6 ruling 5): the India demo case's receipt and its chat, the two amounts ringed in
 * red pen and joined by one pen line, with the investigator's note written by hand along it. From 1080 px the two
 * artefacts sit side by side at the full content width with the note in the gap; under it, cropped, side by side, the
 * note under the receipt. Read out as one sentence (the figure's label); the artefacts' text stays readable.
 */
export function CatchFigure({ receipt }: { receipt: LandingReceipt }) {
  const label = fmt(k.label, { receipt: receipt.amount, chat: k.chat, note: k.note });
  return (
    <figure className="catch" aria-label={label}>
      <figcaption className="catch-cap">{k.caption}</figcaption>

      {/* from 1080 px */}
      <div className="catch-lg">
        <ReceiptSlip
          className="catch-rcp"
          role="group" aria-label={k.receiptLabel}
          amount={
            <PenRing id="catch-r-lg" seed={0.4} delay={0.5} margin={0}>
              {receipt.amount}
            </PenRing>
          }
          paidTo={receipt.paidTo}
          sub={receipt.upi}
          rows={[
            [k.from, receipt.from],
            [k.utr, receipt.utr],
            [k.date, receipt.time],
          ]}
        />
        <p id="catch-note-lg" className="hand catch-note" aria-hidden="true">
          {k.note}
        </p>
        <ChatColumn className="catch-chat" name={k.chatName} note={k.chatNote} role="group" aria-label={k.chatLabel}>
          <Bubble dir="in" time={k.scammerAt}>
            {k.scammer}
          </Bubble>
          <Bubble dir="out" time={k.mineAt} read>
            {k.mineBefore}
            <br />
            <PenRing id="catch-c-lg" seed={1.3} delay={1.05} padX={5} margin={0} className="mr-[6px]">
              {k.chat}
            </PenRing>{" "}
            {fmt(k.mineAfter, { utr: receipt.utr })}
          </Bubble>
        </ChatColumn>
        <PenLink route={wideRoute} seed={2.2} delay={1.6} />
      </div>

      {/* under 1080 px */}
      <div className="catch-sm">
        <div className="catch-sm-left">
          <ReceiptSlip
            id="catch-rcp-sm"
            crop
            role="group" aria-label={k.receiptLabel}
            amount={
              <PenRing id="catch-r-sm" seed={0.4} delay={0.5} margin={0}>
                {receipt.amount}
              </PenRing>
            }
            paidTo={receipt.paidTo}
            sub={receipt.time}
          />
          <p id="catch-note-sm" className="hand catch-note" aria-hidden="true">
            {k.note}
          </p>
        </div>
        <ChatColumn crop name={k.chatName} role="group" aria-label={k.chatLabel}>
          <Bubble dir="in" time={k.scammerAt}>
            {k.scammerShort}
          </Bubble>
          <Bubble dir="out" time={k.mineAt} read>
            {k.mineBefore}
            <br />
            <PenRing id="catch-c-sm" seed={1.3} delay={1.05} padX={5} margin={0} className="mr-[6px]">
              {k.chat}
            </PenRing>{" "}
            {k.mineShort}
          </Bubble>
        </ChatColumn>
        <PenLink route={narrowRoute} seed={2.2} delay={1.6} />
      </div>
    </figure>
  );
}

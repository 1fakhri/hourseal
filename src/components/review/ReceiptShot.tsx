"use client";
// The user's own receipt screenshot, shown as the receipt artefact: the slip's torn edges top and bottom, the picture
// inside, and the value that matters ringed by the red pen (handoff "Receipt slip" + "Pen mark"). It is the real
// screenshot, never a slip rebuilt from what OCR read: when the reading is in doubt, the picture is what the user checks.
import type { ReceiptSlot } from "@/lib/case/data";
import type { Bbox } from "@/lib/ocr/receipt";
import { t } from "@/i18n";
import { PenRing } from "@/components/artefacts/PenMark";
import { cn } from "@/ui/cn";

const r = t.review;

type Band = { y0: number; y1: number };

/**
 * The receipt's text rows as bands (from the boxes OCR found), so a crop is cut in the gap between two rows, never
 * through one (UI gate 2, M5). Boxes on one line merge into one band.
 */
function rowBands(slot: ReceiptSlot): Band[] {
  const boxes = Object.values(slot.fields)
    .map((f) => f?.bbox)
    .filter((b): b is Bbox => !!b)
    .sort((a, b) => a.y0 - b.y0);
  const out: Band[] = [];
  for (const b of boxes) {
    const last = out.at(-1);
    if (last && b.y0 < last.y1 - (last.y1 - last.y0) * 0.3) last.y1 = Math.max(last.y1, b.y1);
    else out.push({ y0: b.y0, y1: b.y1 });
  }
  return out;
}

/** The vertical window around `bbox`: `around` rows above and below, cut halfway between rows (or at the image edge). */
function windowOf(slot: ReceiptSlot, bbox: Bbox, around: number): Band {
  const bands = rowBands(slot);
  const i = bands.findIndex((b) => b.y0 <= (bbox.y0 + bbox.y1) / 2 && (bbox.y0 + bbox.y1) / 2 <= b.y1);
  const h = bbox.y1 - bbox.y0;
  if (i < 0) return { y0: Math.max(0, bbox.y0 - h * (1 + 2 * around)), y1: Math.min(slot.height, bbox.y1 + h * (1 + 2 * around)) };
  const top = Math.max(0, i - around);
  const bot = Math.min(bands.length - 1, i + around);
  // halfway into the gap to the next row out, else a margin of half the receipt's smallest row (a headline amount's own
  // height would reach into the unread line above it, "Transfer Berhasil", or a small print line such as "DEMO DATA"
  // under the last row: taste-8 ruling 7)
  const m = 0.5 * Math.min(h, ...bands.map((b) => b.y1 - b.y0));
  const gapAbove = top > 0 ? (bands[top - 1].y1 + bands[top].y0) / 2 : bands[top].y0 - m;
  const gapBelow = bot < bands.length - 1 ? (bands[bot].y1 + bands[bot + 1].y0) / 2 : bands[bot].y1 + m;
  return { y0: Math.max(0, gapAbove), y1: Math.min(slot.height, gapBelow) };
}

/** A picture taller than this (a whole phone screen) is shown as a window round the value, never whole. */
const TALL = 1.4;

/**
 * The receipt screenshot with `bbox` ringed. `mode`:
 * - `whole`: the whole receipt (a tall phone screenshot: a window of three rows either side of the value);
 * - `window`: the value's row with one row either side;
 * - `row`: only the value's row, narrowed round it so it scales up on a phone (UI gate 2, M4);
 * - `line`: the value's whole row, label and value, the picture's full width (Check on a phone, taste-7 ruling 7);
 * - `focus` (Check from 760): two rows either side of the value, cut in the gaps between rows so no line is sliced
 *   (taste-8 ruling 7: the headline amount was cut in half at the window's top edge), the ringed row in the middle,
 *   scaled so its text reads at about 15 px.
 * The window always leaves the ring room to draw. `seed` fixes the pen's hand.
 */
export function ReceiptShot({
  slot,
  url,
  bbox,
  mode = "window",
  seed = 0.4,
  ring = true,
  still = false,
  className,
}: {
  slot: ReceiptSlot | undefined;
  url: string | undefined;
  bbox?: Bbox;
  mode?: "whole" | "window" | "row" | "line" | "focus";
  seed?: number;
  ring?: boolean;
  /** the ring drawn already, no draw-in */
  still?: boolean;
  className?: string;
}) {
  if (!slot || !url) return <p className="text-small text-ink-2">{r.mismatch.noImage}</p>;
  const w = slot.width;
  const h = slot.height;
  const bh = bbox ? bbox.y1 - bbox.y0 : 0;
  const whole = mode === "whole" && h / w <= TALL;
  const cut = !bbox || whole ? { y0: 0, y1: h } : windowOf(slot, bbox, mode === "row" || mode === "line" ? 0 : mode === "window" ? 1 : mode === "focus" ? 2 : 3);
  // the ring stands about 0.6 of the value's height clear of it: the window keeps that room
  const room = bh * 0.7;
  const band = bbox && !whole ? { y0: Math.max(0, Math.min(cut.y0, bbox.y0 - room)), y1: Math.min(h, Math.max(cut.y1, bbox.y1 + room)) } : cut;
  const regionH = Math.max(1, band.y1 - band.y0);
  const top = band.y0;
  // the horizontal window: the whole width, or (row) the value with room either side for the ring, kept in the image
  const bw = bbox ? bbox.x1 - bbox.x0 : w;
  // (line) the receipt's own margins trimmed evenly: the text's right edge (the right-aligned values) plus room for the
  // ring, and as much off the left, so the whole row reads a little larger on a phone (taste-7 ruling 7)
  const textRight = Math.max(bbox?.x1 ?? 0, ...Object.values(slot.fields).map((f) => f?.bbox?.x1 ?? 0));
  const lineRight = mode === "line" && bbox ? Math.min(w, textRight + bh) : w;
  const lineLeft = mode === "line" && bbox ? Math.max(0, w - lineRight) : 0;
  const regionW = mode === "row" && bbox ? Math.min(w, Math.max(w / 3, bw * 1.5, bw + 4 * bh)) : lineRight - lineLeft;
  const left = mode === "row" && bbox ? Math.max(0, Math.min(w - regionW, (bbox.x0 + bbox.x1) / 2 - regionW / 2)) : lineLeft;
  const pct = (v: number, of: number) => `${(v / of) * 100}%`;
  // focus: the picture's width on screen that sets the ringed row's em (its glyph box is about 0.72 em) at FOCUS_EM
  const focusW = mode === "focus" && bh > 0 ? Math.round((FOCUS_EM * 0.72 * regionW) / bh) + 20 : undefined;
  return (
    <div className={cn("rcp rcp-img", mode === "focus" && "rcp-focus", className)} style={focusW ? { maxWidth: focusW } : undefined}>
      {/* the picture is placed in percent of a box whose aspect ratio is exactly the window's; the ring sits on the same
          box but outside the clip, so the pen may run past the picture's cut edge */}
      <div data-receipt-crop className="relative w-full" style={{ aspectRatio: `${regionW} / ${regionH}` }}>
        <div className="absolute inset-0 overflow-hidden">
          {/* eslint-disable-next-line @next/next/no-img-element -- a local object URL, never optimised */}
          <img
            src={url}
            alt={r.pane.imageAlt}
            className="absolute block h-auto max-w-none"
            style={{ width: pct(w, regionW), left: pct(-left, regionW), top: pct(-top, regionH) }}
          />
        </div>
        {bbox && ring && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute"
            style={{
              // OCR's box hugs the glyphs: widened a little so the ring clears the first and last characters
              left: pct(bbox.x0 - bh * 0.2 - left, regionW),
              top: pct(bbox.y0 - top, regionH),
              width: pct(bw + bh * 0.4, regionW),
              height: pct(bh, regionH),
              // the ringed word's size (its em) in the picture as shown: the pen sizes its ring from it
              fontSize: `${(bh / 0.72 / regionW) * 100}cqw`,
              lineHeight: 1,
            }}
          >
            <PenRing key={`${bbox.x0},${bbox.y0}`} seed={seed} margin={0} className="pen-box" still={still}>
              <span />
            </PenRing>
          </span>
        )}
      </div>
    </div>
  );
}

/** The ringed row's text size on screen (its em, in CSS px) that `focus` scales the screenshot to. */
export const FOCUS_EM = 15.5;

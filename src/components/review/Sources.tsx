"use client";
// Where a value came from, at the size of the decision: a crop of the receipt with the value ringed, the chat
// bubble with the value ringed, and the sheet "See source" opens (bottom sheet on a phone, a dialog on desktop).
import type { ReactNode } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { X } from "@phosphor-icons/react/dist/ssr";
import { t } from "@/i18n";
import type { ChatMessage } from "@/lib/chat/parse";
import type { ReceiptSlot } from "@/lib/case/data";
import { formatWhen } from "@/lib/case/format";
import type { Bbox } from "@/lib/ocr/receipt";
import { Highlighted, SourceView, type SourceRef } from "@/components/case/SourcePane";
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
  // halfway into the gap to the next row out, else a row's height of margin
  const gapAbove = top > 0 ? (bands[top - 1].y1 + bands[top].y0) / 2 : bands[top].y0 - h;
  const gapBelow = bot < bands.length - 1 ? (bands[bot].y1 + bands[bot + 1].y0) / 2 : bands[bot].y1 + h;
  return { y0: Math.max(0, gapAbove), y1: Math.min(slot.height, gapBelow) };
}

/**
 * A window of the receipt around one box, the box ringed, cut on row boundaries. Falls back to the whole receipt
 * without a box. `row`: just the ringed row, zoomed so its text reads at body size on a phone (UI gate 2, M4): the
 * crop is narrowed around the value (a third of the receipt's width at least) so it scales up.
 */
export function ReceiptCrop({ slot, url, bbox, row = false, className }: { slot: ReceiptSlot | undefined; url: string | undefined; bbox?: Bbox; row?: boolean; className?: string }) {
  if (!slot || !url) return <p className="text-small text-ink-secondary">{r.mismatch.noImage}</p>;
  const w = slot.width;
  const h = slot.height;
  const pad = 8;
  const cut = bbox ? windowOf(slot, bbox, row ? 0 : 1) : { y0: 0, y1: h };
  // the ring (the box and its padding) always fits inside the window
  const band = bbox ? { y0: Math.max(0, Math.min(cut.y0, bbox.y0 - pad)), y1: Math.min(h, Math.max(cut.y1, bbox.y1 + pad)) } : cut;
  const regionH = Math.max(1, band.y1 - band.y0);
  const top = band.y0;
  // the horizontal window: the whole width, or (row) the value with room either side, kept inside the image
  const bw = bbox ? bbox.x1 - bbox.x0 : w;
  const regionW = row && bbox ? Math.min(w, Math.max(w / 3, bw * 1.5)) : w;
  const left = row && bbox ? Math.max(0, Math.min(w - regionW, (bbox.x0 + bbox.x1) / 2 - regionW / 2)) : 0;
  return (
    // the border is on an outer box: the image and the ring are placed in percent of a borderless inner box whose aspect
    // ratio is exactly the window's. With the border on the same box (aspect-ratio counts it, percentages do not), the
    // image's large negative offset magnified the 2 px into a 12 px shift: the ring cut through the amount (U6 item 10)
    <div className={cn("w-full overflow-hidden rounded-control border border-line bg-white dark:brightness-[0.92]", className)}>
      <div data-receipt-crop className="relative w-full" style={{ aspectRatio: `${regionW} / ${regionH}` }}>
        {/* eslint-disable-next-line @next/next/no-img-element -- a local object URL, never optimised */}
        <img
          src={url}
          alt={r.pane.imageAlt}
          className="absolute block h-auto max-w-none"
          style={{ width: `${(w / regionW) * 100}%`, left: `${(-left / regionW) * 100}%`, top: `${(-top / regionH) * 100}%` }}
        />
        {bbox && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute rounded-[8px] outline-[3px] outline-accent-ink [outline-style:solid]"
            style={{
              left: `${((bbox.x0 - pad - left) / regionW) * 100}%`,
              top: `${((bbox.y0 - pad / 2 - top) / regionH) * 100}%`,
              width: `${((bbox.x1 - bbox.x0 + 2 * pad) / regionW) * 100}%`,
              height: `${((bbox.y1 - bbox.y0 + pad) / regionH) * 100}%`,
            }}
          />
        )}
      </div>
    </div>
  );
}

/**
 * One chat message as a bubble, the value ringed; `time`: the message's own time is the value (a time mismatch), so
 * the time is ringed (UI gate 2, M5). The message before it, for context, shows from md up (on a phone the ringed
 * bubble stays in the first screen, B2).
 */
export function ChatBubble({ m, value, tz, before, time = false }: { m: ChatMessage | undefined; value: string; tz: string; before?: ChatMessage; time?: boolean }) {
  if (!m) return <p className="text-small text-ink-secondary">{r.pane.none}</p>;
  return (
    <div className="flex flex-col gap-2">
      {/* the message before it, for context */}
      {before && (
        <div className="hidden flex-col gap-1 self-start rounded-[16px] rounded-tl-[6px] border border-line bg-subtle/60 px-4 py-2.5 md:flex">
          <span className="flex flex-wrap items-baseline justify-between gap-x-3 text-caption text-ink-secondary">
            <span className="font-semibold">{before.system ? r.pane.system : before.sender}</span>
            <span className="num">{formatWhen(before.at, tz)}</span>
          </span>
          <p className="line-clamp-3 whitespace-pre-wrap text-small text-ink-secondary [overflow-wrap:anywhere]">{before.text}</p>
        </div>
      )}
      <Bubble m={m} value={value} tz={tz} time={time} />
    </div>
  );
}

function Bubble({ m, value, tz, time }: { m: ChatMessage; value: string; tz: string; time: boolean }) {
  return (
    <div className="flex flex-col gap-1.5 self-start rounded-[16px] rounded-tl-[6px] border border-line-strong/50 bg-paper px-4 py-3">
      <span className="flex flex-wrap items-baseline justify-between gap-x-3 text-caption text-ink-secondary">
        <span className="font-semibold text-ink">{m.system ? r.pane.system : m.sender}</span>
        <span className={cn("num", time && "rounded-[6px] px-1.5 py-0.5 text-small font-semibold text-ink outline-[3px] outline-accent-ink [outline-style:solid]")}>{formatWhen(m.at, tz)}</span>
      </span>
      <p className="whitespace-pre-wrap text-[17px] leading-[26px] text-ink [overflow-wrap:anywhere] [&_mark]:mx-1.5 [&_mark]:rounded-[6px] [&_mark]:px-1 [&_mark]:outline-[3px] [&_mark]:outline-accent-ink">
        <Highlighted text={m.text} value={value} />
      </p>
    </div>
  );
}

/** "See source": the value's source in a sheet. */
export function SourceSheet({
  open,
  onOpenChange,
  title,
  sref,
  messages,
  receipts,
  urls,
  tz,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  title: string;
  sref: SourceRef | null;
  messages: ChatMessage[];
  receipts: ReceiptSlot[];
  urls: Map<string, string>;
  tz: string;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-[rgba(28,25,23,0.45)]" />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed inset-x-0 bottom-0 z-50 mx-auto flex max-h-[85vh] max-w-[560px] flex-col gap-4 overflow-y-auto rounded-t-panel border border-line bg-surface p-5 shadow-[var(--shadow-overlay)] outline-none sm:inset-x-6 sm:bottom-auto sm:top-1/2 sm:-translate-y-1/2 sm:rounded-panel md:p-6"
        >
          <div className="flex items-start justify-between gap-3">
            <Dialog.Title className="text-h2 font-semibold tracking-[-0.01em]">{title}</Dialog.Title>
            <Dialog.Close className="-mr-2 -mt-2 grid size-12 shrink-0 place-items-center rounded-control text-ink-secondary hover:bg-subtle" aria-label={r.close}>
              <X size={20} aria-hidden="true" />
            </Dialog.Close>
          </div>
          {sref && <SourceView r={sref} messages={messages} receipts={receipts} urls={urls} tz={tz} />}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** A small label chip (never interactive). */
export function Chip({ icon, children, tone = "neutral" }: { icon?: ReactNode; children: ReactNode; tone?: "neutral" | "info" | "ok" | "check" }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-caption font-medium",
        tone === "neutral" && "border border-line-strong/50 bg-surface text-ink-secondary",
        tone === "info" && "bg-info-wash text-info",
        tone === "ok" && "bg-ok-wash text-ok",
        tone === "check" && "bg-check-wash text-check",
      )}
    >
      {icon}
      {children}
    </span>
  );
}

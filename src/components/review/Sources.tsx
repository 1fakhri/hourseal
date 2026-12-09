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

/** A window of the receipt around one box, the box ringed. Falls back to the whole receipt without a box. */
export function ReceiptCrop({ slot, url, bbox, className }: { slot: ReceiptSlot | undefined; url: string | undefined; bbox?: Bbox; className?: string }) {
  if (!slot || !url) return <p className="text-small text-ink-secondary">{r.mismatch.noImage}</p>;
  const w = slot.width;
  const h = slot.height;
  const pad = 8;
  const regionH = bbox ? Math.min(h, Math.max(200, (bbox.y1 - bbox.y0) * 3.2)) : h;
  const mid = bbox ? (bbox.y0 + bbox.y1) / 2 : h / 2;
  const top = bbox ? Math.max(0, Math.min(h - regionH, mid - regionH / 2)) : 0;
  return (
    <div className={cn("relative w-full overflow-hidden rounded-control border border-line bg-white", className)} style={{ aspectRatio: `${w} / ${regionH}` }}>
      {/* eslint-disable-next-line @next/next/no-img-element -- a local object URL, never optimised */}
      <img src={url} alt={r.pane.imageAlt} className="absolute left-0 top-0 block h-auto w-full max-w-none" style={{ transform: `translateY(${(-top / h) * 100}%)` }} />
      {bbox && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute rounded-[8px] outline-[3px] outline-accent-ink [outline-style:solid]"
          style={{
            left: `${((bbox.x0 - pad) / w) * 100}%`,
            top: `${((bbox.y0 - pad - top) / regionH) * 100}%`,
            width: `${((bbox.x1 - bbox.x0 + 2 * pad) / w) * 100}%`,
            height: `${((bbox.y1 - bbox.y0 + 2 * pad) / regionH) * 100}%`,
          }}
        />
      )}
    </div>
  );
}

/** One chat message as a bubble, the value ringed. */
export function ChatBubble({ m, value, tz, before }: { m: ChatMessage | undefined; value: string; tz: string; before?: ChatMessage }) {
  if (!m) return <p className="text-small text-ink-secondary">{r.pane.none}</p>;
  return (
    <div className="flex flex-col gap-2">
      {/* the message before it, for context */}
      {before && (
        <div className="flex flex-col gap-1 self-start rounded-[16px] rounded-tl-[6px] border border-line bg-subtle/60 px-4 py-2.5">
          <span className="flex flex-wrap items-baseline justify-between gap-x-3 text-caption text-ink-secondary">
            <span className="font-semibold">{before.system ? r.pane.system : before.sender}</span>
            <span className="mono">{formatWhen(before.at, tz)}</span>
          </span>
          <p className="line-clamp-3 whitespace-pre-wrap text-small text-ink-secondary [overflow-wrap:anywhere]">{before.text}</p>
        </div>
      )}
      <Bubble m={m} value={value} tz={tz} />
    </div>
  );
}

function Bubble({ m, value, tz }: { m: ChatMessage; value: string; tz: string }) {
  return (
    <div className="flex flex-col gap-1.5 self-start rounded-[16px] rounded-tl-[6px] border border-line-strong/50 bg-paper px-4 py-3">
      <span className="flex flex-wrap items-baseline justify-between gap-x-3 text-caption text-ink-secondary">
        <span className="font-semibold text-ink">{m.system ? r.pane.system : m.sender}</span>
        <span className="mono">{formatWhen(m.at, tz)}</span>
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

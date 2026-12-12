"use client";
// Where a value came from, at the size of the decision: the message text with the value ringed by the red pen, and the
// sheet "See source" opens (bottom sheet on a phone, a dialog on desktop). The receipt side is ReceiptShot.
import type { ReactNode } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { X } from "@phosphor-icons/react/dist/ssr";
import { t } from "@/i18n";
import type { ChatMessage } from "@/lib/chat/parse";
import type { ReceiptSlot } from "@/lib/case/data";
import { PenRing } from "@/components/artefacts/PenMark";
import { SourceView, findIn, type SourceRef } from "@/components/case/SourcePane";
import { cn } from "@/ui/cn";

const r = t.review;

/**
 * A message's text with the value ringed in red pen (digits may be grouped differently: "50000" in "₹50,000"). The
 * ringed words stay a `<mark>` (the value, for assistive tech and the page's text) with no highlight of its own: the
 * ring is an overlay, so the line box and the word spaces never change.
 */
export function RingedText({ text, value, seed = 1.3, still = false }: { text: string; value?: string; seed?: number; still?: boolean }) {
  const at = findIn(text, value);
  if (!at) return <>{text}</>;
  const before = text.slice(0, at[0]);
  // at a line start the ring needs no side margin (handoff: 0 at a line start, 9 px inside a sentence)
  const lineStart = before === "" || before.endsWith("\n");
  return (
    <>
      {before}
      <mark className="pen-mark">
        <PenRing seed={seed} padX={5} margin={lineStart ? 0 : 9} delay={0.9} still={still}>
          {text.slice(at[0], at[1])}
        </PenRing>
      </mark>
      {text.slice(at[1])}
    </>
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
        <Dialog.Overlay className="fixed inset-0 z-40 bg-[rgba(20,35,42,0.45)]" />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed inset-x-0 bottom-0 z-50 mx-auto flex max-h-[85vh] max-w-[560px] flex-col gap-4 overflow-y-auto rounded-t-[10px] bg-ground p-5 shadow-[var(--overlay-shadow)] outline-none sm:inset-x-6 sm:bottom-auto sm:top-1/2 sm:-translate-y-1/2 sm:rounded-[10px] md:p-6"
        >
          <div className="flex items-start justify-between gap-3">
            <Dialog.Title className="text-h2">{title}</Dialog.Title>
            <Dialog.Close className="btn btn-text -mr-2 -mt-2 min-w-12 text-ink" aria-label={r.close}>
              <X size={20} aria-hidden="true" />
            </Dialog.Close>
          </div>
          {sref && <SourceView r={sref} messages={messages} receipts={receipts} urls={urls} tz={tz} />}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** A small note on where a value came from ("Read from your receipt", "Confirmed by you"): plain words with an icon, never a pill. */
export function Chip({ icon, children, tone = "neutral" }: { icon?: ReactNode; children: ReactNode; tone?: "neutral" | "info" | "ok" | "check" }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 text-small font-medium",
        tone === "neutral" && "text-ink-2",
        tone === "info" && "text-brand",
        tone === "ok" && "text-ok",
        tone === "check" && "text-needs",
      )}
    >
      {icon}
      {children}
    </span>
  );
}

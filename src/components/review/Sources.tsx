"use client";
// Where a value came from, at the size of the decision: the message text with the value ringed by the red pen, and the
// sheet "See source" opens (bottom sheet on a phone, a dialog on desktop). The receipt side is ReceiptShot.
import * as Dialog from "@radix-ui/react-dialog";
import { t } from "@/i18n";
import type { ChatMessage } from "@/lib/chat/parse";
import type { ReceiptSlot } from "@/lib/case/data";
import { PenRing } from "@/components/artefacts/PenRing";
import { SourceView, findIn, type SourceRef } from "@/components/case/SourcePane";
import { Icon } from "@/ui/Icon";

const r = t.review;

/**
 * A message's text with the value ringed in red pen (digits may be grouped differently: "50000" in "₹50,000"). The
 * ringed words stay a `<mark>` (the value, for assistive tech and the page's text) with no highlight of its own: the
 * ring is an overlay, so the line box and the word spaces never change. `id` names the ring for a PenConnector.
 */
export function RingedText({ text, value, id, draw = false }: { text: string; value?: string; id?: string; draw?: boolean }) {
  const at = findIn(text, value);
  if (!at) return <>{text}</>;
  return (
    <>
      {text.slice(0, at[0])}
      <mark className="pen-mark">
        <PenRing id={id} draw={draw}>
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
          className="fixed inset-x-0 bottom-0 z-50 mx-auto flex max-h-[85vh] max-w-[560px] flex-col gap-4 overflow-y-auto rounded-t-[10px] bg-paper p-5 pb-[calc(20px+env(safe-area-inset-bottom))] shadow-[var(--shadow-shot)] outline-none sm:inset-x-6 sm:bottom-auto sm:top-1/2 sm:-translate-y-1/2 sm:rounded-[10px] md:p-6"
        >
          <div className="flex items-start justify-between gap-3">
            <Dialog.Title className="text-[20px] leading-[26px]">{title}</Dialog.Title>
            <Dialog.Close className="textbtn -mr-2 -mt-2 min-w-12 text-ink" aria-label={r.close}>
              <Icon name="close" />
            </Dialog.Close>
          </div>
          {sref && <SourceView r={sref} messages={messages} receipts={receipts} urls={urls} tz={tz} />}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

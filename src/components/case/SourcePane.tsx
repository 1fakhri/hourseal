"use client";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ChatsCircle, PencilSimple, Question, Receipt } from "@phosphor-icons/react/dist/ssr";
import { fmt, t } from "@/i18n";
import type { ChatMessage } from "@/lib/chat/parse";
import type { ReceiptSlot } from "@/lib/case/data";
import { formatWhen } from "@/lib/case/format";
import type { ReviewSource } from "@/lib/review/buildFields";
import type { LocalFile } from "@/lib/store/db";
import { cn } from "@/ui/cn";

const p = t.review.pane;

export type SourceRef = { id: string; label: string; source: ReviewSource; value?: string; display?: string };

/** Object URLs for the receipt images on the device (revoked when the screen goes). */
export function useImageUrls(files: LocalFile[]): Map<string, string> {
  const images = useMemo(() => files.filter((f) => f.kind !== "chat_export"), [files]);
  const [urls, setUrls] = useState<Map<string, string>>(new Map());
  useEffect(() => {
    const m = new Map(images.map((f) => [f.id, URL.createObjectURL(f.blob)]));
    const raf = requestAnimationFrame(() => setUrls(m));
    return () => {
      cancelAnimationFrame(raf);
      m.forEach((u) => URL.revokeObjectURL(u));
    };
  }, [images]);
  return urls;
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** Finds the value in a message: digits may be grouped differently ("50000" in "₹50,000"). */
function findIn(text: string, value?: string): [number, number] | null {
  const v = value?.trim();
  if (!v) return null;
  const digits = v.replace(/\.0+$/, "").replace(/\D/g, "");
  const alnum = v.replace(/\.0+$/, "").replace(/[^0-9A-Za-z]/g, "");
  const numeric = digits.length >= 3 && digits.length >= alnum.length * 0.8;
  const re = numeric
    ? new RegExp(digits.split("").map(esc).join(String.raw`[ .,\-]?`))
    : new RegExp(esc(v).replace(/\s+/g, String.raw`\s+`), "i");
  const m = re.exec(text);
  if (!m) return null;
  // an amount is ringed with its currency sign ("₹50,000", "Rp 2.500.000")
  const sign = numeric ? /(?:₹|Rs\.?\s?|INR\s?|Rp\.?\s?|IDR\s?)$/i.exec(text.slice(Math.max(0, m.index - 4), m.index)) : null;
  return [m.index - (sign ? sign[0].length : 0), m.index + m[0].length];
}

/** The message text with the value ringed (digits may be grouped differently: "50000" in "₹50,000"). */
export function Highlighted({ text, value }: { text: string; value?: string }) {
  const at = findIn(text, value);
  if (!at) return <>{text}</>;
  return (
    <>
      {text.slice(0, at[0])}
      <mark className="rounded-[4px] bg-accent-wash px-0.5 font-semibold text-ink outline-2 outline-accent">{text.slice(at[0], at[1])}</mark>
      {text.slice(at[1])}
    </>
  );
}

function Head({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <p className="flex items-center gap-2 text-small font-semibold text-ink-secondary">
      {icon}
      {children}
    </p>
  );
}

/** Where a value came from: the chat message (with its neighbours) or the receipt with the value's box highlighted. */
export function SourceView({
  r,
  messages,
  receipts,
  urls,
  tz,
}: {
  r: SourceRef;
  messages: ChatMessage[];
  receipts: ReceiptSlot[];
  urls: Map<string, string>;
  tz: string;
}) {
  const s = r.source;
  if (s.kind === "chat") {
    const i = messages.findIndex((m) => m.id === s.messageId);
    if (i < 0) return <p className="text-small text-ink-secondary">{p.none}</p>;
    const around = messages.slice(Math.max(0, i - 1), i + 2);
    return (
      <div className="flex flex-col gap-3">
        <Head icon={<ChatsCircle size={20} aria-hidden="true" />}>{p.chat}</Head>
        <ol className="flex flex-col gap-2">
          {around.map((m) => {
            const main = m.id === s.messageId;
            return (
              <li
                key={m.id}
                aria-current={main ? "true" : undefined}
                className={cn("flex flex-col gap-1 rounded-control border px-3 py-2.5", main ? "border-accent bg-surface" : "border-line bg-paper")}
              >
                <span className="flex flex-wrap items-baseline justify-between gap-x-3 text-caption text-ink-secondary">
                  <span className="font-medium text-ink">{m.system ? "WhatsApp" : m.sender}</span>
                  <span className="num">{formatWhen(m.at, tz)}</span>
                </span>
                <span className={cn("whitespace-pre-wrap text-small [overflow-wrap:anywhere]", main ? "text-ink" : "text-ink-secondary")}>
                  {main ? <Highlighted text={m.text} value={r.value} /> : m.text}
                </span>
              </li>
            );
          })}
        </ol>
      </div>
    );
  }
  if (s.kind === "receipt") {
    const slot = receipts.find((x) => x.fileId === s.fileId);
    const url = urls.get(s.fileId);
    if (!url || !slot) return <p className="text-small text-ink-secondary">{p.noImage}</p>;
    const b = s.bbox;
    const pad = 6;
    return (
      <div className="flex flex-col gap-3">
        <Head icon={<Receipt size={20} aria-hidden="true" />}>{p.receipt}</Head>
        <div className="relative overflow-hidden rounded-control border border-line bg-white">
          {/* eslint-disable-next-line @next/next/no-img-element -- a local object URL, never optimised */}
          <img src={url} alt={p.imageAlt} className="block h-auto w-full" />
          {b && (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute rounded-[6px] bg-accent/25 outline-2 outline-accent-ink"
              style={{
                left: `${((b.x0 - pad) / slot.width) * 100}%`,
                top: `${((b.y0 - pad) / slot.height) * 100}%`,
                width: `${((b.x1 - b.x0 + 2 * pad) / slot.width) * 100}%`,
                height: `${((b.y1 - b.y0 + 2 * pad) / slot.height) * 100}%`,
              }}
            />
          )}
        </div>
        {r.display && (
          <p className="text-small text-ink-secondary">
            {fmt(p.highlight, { value: "" })}
            <span className={cn("font-medium text-ink", /@|\d{5,}/.test(r.display) && !/^(?:₹|Rp )/.test(r.display) ? "mono" : "num")}>{r.display}</span>
          </p>
        )}
      </div>
    );
  }
  return (
    <div className="flex items-start gap-2 text-small text-ink-secondary">
      {r.value ? <PencilSimple size={20} aria-hidden="true" className="mt-px shrink-0" /> : <Question size={20} aria-hidden="true" className="mt-px shrink-0" />}
      <span>{r.value ? p.user : p.none}</span>
    </div>
  );
}

/** Desktop: the sticky left pane showing the selected field's source. */
export function SourcePane(props: { r: SourceRef | null } & Omit<Parameters<typeof SourceView>[0], "r">) {
  return (
    <aside aria-labelledby="source-title" className="flex flex-col gap-4 rounded-panel border border-line bg-surface p-5">
      <div className="flex flex-col gap-0.5">
        <h2 id="source-title" className="text-[17px] leading-[26px]">
          {p.title}
        </h2>
        {props.r && <p className="text-small text-ink-secondary">{props.r.label}</p>}
      </div>
      <div aria-live="polite">{props.r ? <SourceView {...props} r={props.r} /> : <p className="text-small text-ink-secondary">{p.empty}</p>}</div>
    </aside>
  );
}

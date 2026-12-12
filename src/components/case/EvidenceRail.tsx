"use client";
// The case's right rail from 1080 px (taste-7 ruling 1): the case's evidence object beside every in-case screen, never a
// dashboard. The receipt slip (the user's own screenshot, cropped round the paid amount and ringed), the chat line that
// matters under it, and the seal slot: an unfilled outline with "Not sealed yet" until the case is sealed, then the real
// rosette drawn from the manifest hash with the time it was sealed. It reads only what the screen already holds (the
// case and its device data) and changes nothing. Below 1080 it is not shown: its content already lives in the pages.
// Decorative for assistive tech (aria-hidden): every fact in it is also in the page.
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { fmt, t } from "@/i18n";
import type { CaseData, PackRecord } from "@/lib/case/data";
import { currentPack, orderedReceipts } from "@/lib/case/data";
import { formatClock, formatSealed } from "@/lib/case/format";
import { chosenVictim } from "@/lib/case/victim";
import type { ChatMessage } from "@/lib/chat/parse";
import type { LocalCase } from "@/lib/store/db";
import { Bubble, ChatColumn } from "@/components/artefacts/ChatColumn";
import { ReceiptShot } from "@/components/review/ReceiptShot";
import { RingedText } from "@/components/review/Sources";
import { Rosette } from "@/components/seal/Rosette";
import { cn } from "@/ui/cn";

const k = t.caseRail;

/** The element the case layout keeps for the rail (null: this layout has none, or it is not mounted yet). */
export const RailTarget = createContext<HTMLElement | null>(null);

/** Renders `children` into the case layout's rail. Nothing where the layout has no rail. */
export function InRail({ children }: { children: ReactNode }) {
  const el = useContext(RailTarget);
  return el ? createPortal(children, el) : null;
}

/** A blob's object URL while it is shown, revoked after. */
function useObjectUrl(blob: Blob | undefined) {
  const [url, setUrl] = useState<{ blob: Blob; url: string }>();
  useEffect(() => {
    if (!blob) return;
    const u = URL.createObjectURL(blob);
    const raf = requestAnimationFrame(() => setUrl({ blob, url: u }));
    return () => {
      cancelAnimationFrame(raf);
      URL.revokeObjectURL(u);
    };
  }, [blob]);
  return url && url.blob === blob ? url.url : undefined;
}

const MONEY = /(?:₹|Rs\.?\s?|INR\s?|Rp\.?\s?|IDR\s?)\d[\d.,]*\d/i;

/** Whole units of an amount as written ("Rp 2.500.000", "₹50,000", "49999.00"): its digits without the cents. */
const units = (v: string) => v.replace(/^\D+/, "").replace(/[.,]\d{2}$/, "").replace(/\D/g, "");

/**
 * The chat line that matters: the victim's own message naming the receipt's amount (`paid`), else the one with an
 * amount closest to the payment (else any message with an amount, closest to it), and the amount it names. Only once
 * the user has said who the victim is (H-1): before that the chat is not read, here either.
 */
export function railChatLine(
  chat: CaseData["chat"],
  scamAt: string | undefined,
  paid?: string,
): { msg: ChatMessage; amount: string; mine: boolean; other?: string } | null {
  const victim = chosenVictim(chat);
  if (!chat || !victim) return null;
  const withMoney = chat.messages.filter((m) => !m.system && MONEY.test(m.text));
  if (!withMoney.length) return null;
  const at = scamAt ? Date.parse(scamAt) : NaN;
  const dist = (m: ChatMessage) => (Number.isFinite(at) ? Math.abs(Date.parse(m.at) - at) : -Date.parse(m.at));
  const mine = withMoney.filter((m) => m.sender === victim);
  // the same transfer as the receipt beside it (two transfers: never the second's line under the first's receipt)
  const same = paid ? mine.filter((m) => units(MONEY.exec(m.text)![0]) === units(paid)) : [];
  const pool = same.length ? same : mine.length ? mine : withMoney;
  const msg = [...pool].sort((a, b) => dist(a) - dist(b))[0];
  const other = chat.messages.find((m) => !m.system && m.sender !== victim)?.sender;
  return { msg, amount: MONEY.exec(msg.text)![0], mine: msg.sender === victim, other };
}

/** "DigiCert" from the TSA's certificate name ("DigiCert SHA256 RSA4096 Timestamp Responder 2025 1"). */
export function tsaShort(tsa: string): string {
  if (/digicert/i.test(tsa)) return "DigiCert";
  if (/freetsa/i.test(tsa)) return "FreeTSA";
  return tsa.split(/[\s,]/)[0] || tsa;
}

/** "5:57 PM IST" from the pack's timestamp, in the case's zone. */
const sealedClock = (pack: PackRecord, tz: string) => formatSealed(pack.tsaTime, tz).split(", ")[0];

/** The seal: the real rosette and its line once sealed, else the outline and "Not sealed yet". `hero`: the Sealed page. */
function SealSlot({ c, pack, hero, animate, note }: { c: LocalCase; pack: PackRecord | undefined; hero: boolean; animate: boolean; note: string }) {
  const size = hero ? 240 : 168;
  if (pack)
    return (
      <div className={cn("rail-seal", hero && "rail-seal-hero")} data-rail-seal="sealed">
        <Rosette hash={pack.sha256} variant="full" size={size} animate={animate} />
        <p className="rail-seal-line">{fmt(k.sealed, { time: sealedClock(pack, c.tz), tsa: tsaShort(pack.tsa) })}</p>
      </div>
    );
  return (
    <div className="rail-seal" data-rail-seal="open">
      {/* the seal's place, drawn as an unfilled outline: the rosette's rings in the rule ink, no colour */}
      <svg viewBox="-100 -100 200 200" width={size} height={size} className="rail-seal-outline" focusable="false">
        <circle r="97" />
        <circle r="88" />
        <circle r="58" />
        <circle r="30" />
      </svg>
      <p className="rail-seal-line">{k.notSealed}</p>
      <p className="rail-quiet">{note}</p>
    </div>
  );
}

/**
 * The rail's content. `data`: the case's device data as the screen holds it (undefined while it loads: the seal slot
 * only). `seal`: "hero" puts the seal first at about 240 px (the Sealed page, ruling 2). `evidence`: false where the page
 * itself shows the receipt beside the chat (the open mismatch on Check), so the rail never repeats an artefact beside itself.
 * `justSealed`: the seal draws in once.
 */
export function EvidenceRail({
  c,
  data,
  pack: packIn,
  seal = "slot",
  evidence = true,
  justSealed = false,
}: {
  c: LocalCase;
  data: Pick<CaseData, "files" | "receipts" | "chat" | "packs"> | undefined;
  pack?: PackRecord;
  seal?: "slot" | "hero";
  evidence?: boolean;
  justSealed?: boolean;
}) {
  const pack = packIn ?? (data ? currentPack(data) : undefined);
  const receipt = useMemo(() => (data ? orderedReceipts(data).find((r) => !r.failed && r.fields.amount?.bbox) : undefined), [data]);
  const blob = receipt && data?.files.find((f) => f.id === receipt.fileId)?.blob;
  const url = useObjectUrl(evidence ? blob : undefined);
  const paid = receipt?.fields.amount?.value;
  const line = useMemo(() => (evidence && data ? railChatLine(data.chat, c.scamAt, paid) : null), [evidence, data, c.scamAt, paid]);
  const showReceipt = evidence && !!receipt && !!url;
  const hero = seal === "hero";
  // no evidence yet: the seal slot and one quiet line about what goes here
  const slot = <SealSlot c={c} pack={pack} hero={hero} animate={justSealed} note={showReceipt || line || !evidence ? k.sealWhat : k.empty} />;
  return (
    <InRail>
      <div className="rail" data-testid="evidence-rail">
        {hero && slot}
        {showReceipt && (
          <figure className="rail-fig">
            <figcaption>{k.receipt}</figcaption>
            <ReceiptShot slot={receipt} url={url} bbox={receipt!.fields.amount!.bbox} mode="window" seed={0.7} />
          </figure>
        )}
        {line && (
          <figure className="rail-fig">
            <figcaption>{k.chat}</figcaption>
            <ChatColumn name={line.mine ? (line.other ?? k.chat) : line.msg.sender} crop className="rail-chat">
              <Bubble dir={line.mine ? "out" : "in"} time={formatClock(line.msg.at, c.tz)}>
                <RingedText text={line.msg.text} value={line.amount} />
              </Bubble>
            </ChatColumn>
          </figure>
        )}
        {!hero && slot}
      </div>
    </InRail>
  );
}

"use client";
// The case's right rail from 1080 px (taste-7 ruling 1, taste-8 rulings 1 and 2): the case's evidence object beside
// every in-case screen, never a dashboard. The receipt's ringed row (the user's own screenshot, cropped round the paid
// amount), the chat line that names it, and the seal: building one ring per finished step until the case is sealed,
// then the real rosette drawn from the manifest hash with the time it was sealed. On Check only the seal. It reads only what the screen already holds (the
// case and its device data) and changes nothing. Below 1080 it is not shown: its content already lives in the pages.
// Decorative for assistive tech (aria-hidden): every fact in it is also in the page.
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";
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
import { PREVIEW_SEED, rosette, rosetteRings } from "@/lib/seal/rosette";
import { stepIndex } from "./ProgressRail";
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

const MONEY = /(?:₹|Rs\.?\s?|INR\s?|Rp\.?\s?|IDR\s?)\d[\d.,]*\d/gi;

/** Whole units of an amount as written ("Rp 2.500.000", "₹50,000", "49999.00"): its digits without the cents. */
const units = (v: string) => v.replace(/^\D+/, "").replace(/[.,]\d{2}$/, "").replace(/\D/g, "");

/**
 * The chat line that matters: a message naming the receipt's own amount (`paid`), the victim's first, else anyone's
 * (the scammer's request for it), nearest the payment, and that amount to ring. Failing an exact match, a lookalike
 * within 1 % (₹50,000 in the chat against ₹49,999.00 on the receipt: the case's own mismatch, which Check asks about).
 * No line names it (or no receipt amount): no line at all, never a line naming another amount (two transfers: never the
 * second's line under the first's receipt). Only once the user has said who the victim is (H-1): before that the chat
 * is not read, here either.
 */
export function railChatLine(
  chat: CaseData["chat"],
  scamAt: string | undefined,
  paid?: string,
): { msg: ChatMessage; amount: string; mine: boolean; other?: string } | null {
  const victim = chosenVictim(chat);
  if (!chat || !victim || !paid) return null;
  const want = units(paid);
  if (!want) return null;
  const near = (a: string) => Math.abs(Number(units(a)) - Number(want)) <= Number(want) / 100;
  const exact = (m: ChatMessage) => (m.text.match(MONEY) ?? []).find((a) => units(a) === want);
  const lookalike = (m: ChatMessage) => (m.text.match(MONEY) ?? []).find(near);
  const said = chat.messages.filter((m) => !m.system);
  let named = exact;
  let hits = said.filter((m) => exact(m));
  if (!hits.length) [named, hits] = [lookalike, said.filter((m) => lookalike(m))];
  if (!hits.length) return null;
  const at = scamAt ? Date.parse(scamAt) : NaN;
  const dist = (m: ChatMessage) => (Number.isFinite(at) ? Math.abs(Date.parse(m.at) - at) : -Date.parse(m.at));
  const mine = hits.filter((m) => m.sender === victim);
  const msg = [...(mine.length ? mine : hits)].sort((a, b) => dist(a) - dist(b))[0];
  const other = chat.messages.find((m) => !m.system && m.sender !== victim)?.sender;
  return { msg, amount: named(msg)!, mine: msg.sender === victim, other };
}

/** "DigiCert" from the TSA's certificate name ("DigiCert SHA256 RSA4096 Timestamp Responder 2025 1"). */
export function tsaShort(tsa: string): string {
  if (/digicert/i.test(tsa)) return "DigiCert";
  if (/freetsa/i.test(tsa)) return "FreeTSA";
  return tsa.split(/[\s,]/)[0] || tsa;
}

/** "5:57 PM IST" from the pack's timestamp, in the case's zone. */
const sealedClock = (pack: PackRecord, tz: string) => formatSealed(pack.tsaTime, tz).split(", ")[0];

/** The steps a seal waits on (evidence, check, report): how many are finished at the case's status. */
const STEPS_TO_SEAL = 3;
export function stepsDone(status: LocalCase["status"]): number {
  return Math.max(0, Math.min(STEPS_TO_SEAL, stepIndex(status)));
}

/**
 * Something drawn once per session per case (`key`): true the first time (draw it in), false after (static). Read once,
 * when the rail mounts; `mark` records it once it has been drawn.
 */
function useOnce(key: string, count = 1): [number, () => void] {
  const [before] = useState(() => {
    try {
      return Number(sessionStorage.getItem(key) ?? 0) || 0;
    } catch {
      return count; // no storage: never animate twice, so never animate
    }
  });
  const mark = useCallback(() => {
    try {
      if (Number(sessionStorage.getItem(key) ?? 0) < count) sessionStorage.setItem(key, String(count));
    } catch {
      /* private mode: nothing to remember */
    }
  }, [key, count]);
  return [before, mark];
}

const PREVIEW = { ink: "#8FAAA2", ink2: "#B9CCC5" };

/**
 * The seal before sealing (taste-8 ruling 2): one ring per finished step (evidence, check, report) in the faint outline
 * ink, from a fixed generic geometry (PREVIEW_SEED, never user data), the seal's edge a hairline. A ring draws in the
 * first time it shows in a session, then stays still on every later screen.
 */
function SealProgress({ c, size }: { c: LocalCase; size: number }) {
  const done = stepsDone(c.status);
  const rings = useMemo(() => rosetteRings(rosette(PREVIEW_SEED, { variant: "full", size })), [size]);
  const [drawnBefore, mark] = useOnce(`hs-seal-rings:${c.id}`, done);
  useEffect(() => {
    const id = window.setTimeout(mark, 1600);
    return () => window.clearTimeout(id);
  }, [mark]);
  return (
    <svg viewBox="-500 -500 1000 1000" width={size} height={size} className="seal-progress" aria-hidden="true" focusable="false" data-rings={done}>
      <circle r="489" className="seal-progress-edge" />
      {rings.slice(0, done).map((ring, i) => {
        const draw = i >= drawnBefore;
        const first = ring[0]?.delay ?? 0;
        return (
          <g key={i} data-ring={i + 1} data-draw={draw || undefined}>
            {ring.map((p, j) => (
              <path
                key={j}
                d={p.d}
                fill="none"
                stroke={p.ink === "ink" ? PREVIEW.ink : PREVIEW.ink2}
                strokeWidth={p.width}
                strokeLinecap="round"
                pathLength={draw ? 1 : undefined}
                style={draw ? ({ "--d": `${(p.delay - first).toFixed(3)}s` } as CSSProperties) : undefined}
              />
            ))}
          </g>
        );
      })}
    </svg>
  );
}

/** The seal: the real rosette and its line once sealed, else the seal building ring by ring. `hero`: the Sealed page. */
function SealSlot({ c, pack, hero, animate, note }: { c: LocalCase; pack: PackRecord | undefined; hero: boolean; animate: boolean; note: string }) {
  const size = hero ? 240 : 200;
  if (pack)
    return (
      <div className={cn("rail-seal", hero && "rail-seal-hero")} data-rail-seal="sealed">
        <Rosette hash={pack.sha256} variant="full" size={size} animate={animate} />
        <p className="rail-seal-line">{fmt(k.sealed, { time: sealedClock(pack, c.tz), tsa: tsaShort(pack.tsa) })}</p>
      </div>
    );
  return (
    <div className="rail-seal" data-rail-seal="open">
      <SealProgress c={c} size={size} />
      <p className="rail-seal-line">{fmt(k.progress, { n: stepsDone(c.status), total: STEPS_TO_SEAL })}</p>
      <p className="rail-quiet">{note}</p>
    </div>
  );
}

/**
 * The rail's content. `data`: the case's device data as the screen holds it (undefined while it loads: the seal slot
 * only). `seal`: "hero" puts the seal first at about 240 px (the Sealed page, ruling 2). `evidence`: false on Check
 * (taste-8 ruling 1: the questions set the receipt and the chat out large themselves; the rail holds only the seal).
 * `justSealed`: the seal draws in once. The pen rings draw in the first time the rail shows them in a session, then
 * stay still (R4 review M3: a ring caught mid-draw on every page change read as a glitch).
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
  const inked = showReceipt || !!line;
  const [penBefore, markPen] = useOnce(`hs-rail-pen:${c.id}`);
  const still = penBefore > 0;
  useEffect(() => {
    if (!inked) return;
    const id = window.setTimeout(markPen, 2400);
    return () => window.clearTimeout(id);
  }, [inked, markPen]);
  const hero = seal === "hero";
  // no evidence yet: the seal slot and one quiet line about what goes here
  const slot = <SealSlot c={c} pack={pack} hero={hero} animate={justSealed} note={inked || !evidence ? k.sealWhat : k.empty} />;
  return (
    <InRail>
      <div className="rail" data-testid="evidence-rail">
        {hero && slot}
        {showReceipt && (
          <figure className="rail-fig">
            <figcaption>{k.receipt}</figcaption>
            {/* the ringed row, label and value, the receipt's margins trimmed: its values read at 14 px or more */}
            <ReceiptShot slot={receipt} url={url} bbox={receipt!.fields.amount!.bbox} mode="line" seed={0.7} still={still} />
          </figure>
        )}
        {line && (
          <figure className="rail-fig">
            <figcaption>{k.chat}</figcaption>
            <ChatColumn name={line.mine ? (line.other ?? k.chat) : line.msg.sender} crop className="rail-chat">
              <Bubble dir={line.mine ? "out" : "in"} time={formatClock(line.msg.at, c.tz)}>
                <RingedText text={line.msg.text} value={line.amount} still={still} />
              </Bubble>
            </ChatColumn>
          </figure>
        )}
        {!hero && slot}
      </div>
    </InRail>
  );
}

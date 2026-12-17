"use client";
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode, type UIEvent } from "react";
import { fmt, t } from "@/i18n";
import { TOKEN_SRC, type ExtractionRequest } from "@/lib/ai/schema";
import { chatBubbles, hiddenByKind, receiptValue } from "@/lib/case/aiSees";
import { breakSegments } from "@/lib/case/breaks";
import type { TokenMap } from "@/lib/privacy/tokenize";
import { cn } from "@/ui/cn";
import { Icon } from "@/ui/Icon";
import { Breakable } from "./Breakable";

const a = t.evidence.aiSees;
const SPLIT = new RegExp(`(${TOKEN_SRC})`, "g");
const IS_TOKEN = new RegExp(`^${TOKEN_SRC}$`);
const STAGGER_MS = 60;
const MAX_STEPS = 40;
// the morph also starts this long after the panel mounts with data, seen or not: no view stays on the struck values
const FALLBACK_MS = 9_000;
const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

type Seg = { text: string; token: boolean; n: number };
type Pane = "phone" | "ai";

/** Splits sent text into plain runs and tokens; tokens are numbered in reading order for the morph. */
function segments(text: string, counter: { n: number }): Seg[] {
  return text
    .split(SPLIT)
    .filter((s) => s !== "")
    .map((s) => (IS_TOKEN.test(s) ? { text: s, token: true, n: counter.n++ } : { text: s, token: false, n: -1 }));
}

/**
 * "What the AI sees" as a before and after (v3 evidence.html `.compare`): "On your phone" (the chat and receipt as they
 * are on this device) next to "Sent to the AI" (exactly what /api/extract receives: the tokenized chat and receipt),
 * both as WhatsApp chats (depicted artefacts) with human times. Side by side from 721 px, one under the other on a
 * phone. Labels are mono chips in the petrol tint (ruling R4). When the panel comes into view (or
 * FALLBACK_MS after it mounts, seen or not), each identifier in the AI pane turns into its label one by one (180 ms,
 * 60 ms apart) and the counter ticks up with it, so it always equals the labels on screen; Replay reruns it. Reduced
 * motion: no stagger. Presentation only: the AI pane is the sent text, read back; the phone pane puts each label's
 * real value back from the case's token map. In the AI pane the label is always the text: the struck real value
 * before the morph is drawn by CSS only (U8 item 1). "Show the exact text sent" is the request body, word for word.
 */
export function AiSeesPanel({
  body,
  map,
  windowed,
  receiptCount,
  country,
  tz,
  victim,
  dateAmbiguous,
  raws,
}: {
  /** exactly what /api/extract receives (buildAiRequest's body): both the AI pane and "Show the exact text sent" read it */
  body: ExtractionRequest;
  /** each chat token occurrence's own text on the phone, in reading order (a first name sharing a full name's label) */
  raws?: string[];
  map: TokenMap;
  windowed?: { kept: number; total: number };
  receiptCount: number;
  country: "in" | "id";
  tz: string;
  /** the real name of the sender marked "This is me" (their bubbles sit on the right) */
  victim?: string;
  /** the chat's date order is still a question: dates show as written, marked */
  dateAmbiguous: boolean;
}) {
  const ref = useRef<HTMLElement>(null);
  const chat = body.chat;
  const receipt = body.receipt as Record<string, string>;
  const key = chat + "\u0000" + JSON.stringify(receipt);
  const { bubbles, rows, total, distinct, byKind, order, chatTokens } = useMemo(() => {
    const counter = { n: 0 };
    const bubbles = chatBubbles(chat, tz, dateAmbiguous).map((b) => ({
      ...b,
      senderSegs: segments(b.sender, counter),
      segs: segments(b.text, counter),
    }));
    const chatTokens = counter.n;
    const rows = Object.entries(receipt).map(([k, v]) => {
      const shown = IS_TOKEN.test(v) ? v : receiptValue(k, v, country, tz);
      return { k, segs: segments(shown, counter) };
    });
    // every distinct token of every kind is one hidden detail; `order` is the n at which each one first appears
    const all = [...bubbles.flatMap((b) => [...b.senderSegs, ...b.segs]), ...rows.flatMap((r) => r.segs)].filter((s) => s.token);
    const first = new Map<string, number>();
    for (const s of all) if (!first.has(s.text)) first.set(s.text, s.n);
    const byKind = hiddenByKind([...first.keys()]);
    return {
      bubbles,
      rows,
      total: counter.n,
      distinct: first.size,
      byKind,
      order: [...first.values()],
      chatTokens,
    };
  }, [chat, receipt, country, tz, dateAmbiguous]);

  // the morph runs once per payload, when the panel is first seen
  const [run, setRun] = useState<{ key: string; shown: number } | null>(null);
  const [seenKey, setSeenKey] = useState<string | null>(null);
  const [replays, setReplays] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (typeof IntersectionObserver === "undefined") {
      const raf = requestAnimationFrame(() => setSeenKey(key));
      return () => cancelAnimationFrame(raf);
    }
    const io = new IntersectionObserver((entries) => entries.some((x) => x.isIntersecting) && setSeenKey(key), { threshold: 0.2 });
    io.observe(el);
    return () => io.disconnect();
  }, [key]);
  useEffect(() => {
    if (total === 0) return;
    const id = setTimeout(() => setSeenKey(key), FALLBACK_MS);
    return () => clearTimeout(id);
  }, [key, total]);
  useEffect(() => {
    if (seenKey !== key) return;
    if (total === 0 || reducedMotion()) {
      const raf = requestAnimationFrame(() => setRun({ key, shown: total }));
      return () => cancelAnimationFrame(raf);
    }
    const step = Math.max(1, Math.ceil(total / MAX_STEPS));
    let shown = 0;
    const id = setInterval(() => {
      shown = Math.min(total, shown + step);
      setRun({ key, shown });
      if (shown >= total) clearInterval(id);
    }, STAGGER_MS);
    return () => clearInterval(id);
  }, [seenKey, key, total, replays]);
  // from the struck values again (a demo recording can always show it); reduced motion: the labels at once
  const replay = () => {
    setSeenKey(key);
    if (reducedMotion()) return setRun({ key, shown: total });
    setRun({ key, shown: 0 });
    setReplays((n) => n + 1);
  };

  const shown = run?.key === key ? run.shown : 0;
  const done = shown >= total;
  // the labels on screen so far: a detail counts once its first label has arrived
  const hiddenNow = order.filter((n) => n < shown).length;
  const counter = hiddenNow === 1 ? a.hiddenOne : fmt(a.hidden, { n: hiddenNow });
  const kindList = [...byKind].map(([k, n]) => `${a.kinds[k] ?? k}${n > 1 ? ` (${n})` : ""}`).join(", ");
  const real = (tok: string) => map.get(tok)?.value;
  // held in place (invisible) until the first morph has run, so nothing moves when it appears
  const replayButton = (
    <button type="button" onClick={replay} className={cn("textbtn", done || replays > 0 ? "" : "invisible")}>
      {a.replay}
    </button>
  );
  const isMine = (sender: string) => !!victim && (sender === victim || real(sender) === victim);
  // the chat's other side names the column (WhatsApp's header)
  const head = bubbles.find((b) => !b.system && !isMine(b.sender));

  // the two panes scroll together on desktop
  const scrollers = useRef<Partial<Record<Pane, HTMLDivElement | null>>>({});
  // the pane just scrolled by the mirror: its echo is ignored until the flag clears, two frames on (the echo's scroll
  // event fires in the next frame's scroll steps). Cleared by the frames, never by the echo itself, so a mirror
  // that changed nothing (no echo comes) cannot leave the flag set and swallow the user's next scroll.
  const syncing = useRef<Pane | null>(null);
  const clear = useRef(0);
  useEffect(() => () => cancelAnimationFrame(clear.current), []);
  const onScroll = (from: Pane) => (ev: UIEvent<HTMLDivElement>) => {
    if (syncing.current === from) return;
    const to: Pane = from === "ai" ? "phone" : "ai";
    const other = scrollers.current[to];
    const el = ev.currentTarget;
    if (!other || other.offsetParent === null) return;
    const ratio = el.scrollTop / Math.max(1, el.scrollHeight - el.clientHeight);
    const target = ratio * (other.scrollHeight - other.clientHeight);
    if (Math.abs(other.scrollTop - target) < 1) return;
    syncing.current = to;
    other.scrollTop = target;
    cancelAnimationFrame(clear.current);
    clear.current = requestAnimationFrame(() => {
      clear.current = requestAnimationFrame(() => {
        syncing.current = null;
      });
    });
  };

  const empty = bubbles.length === 0 && rows.length === 0;
  const exact = useMemo(() => JSON.stringify(body, null, 2), [body]);

  const pane = (which: Pane) => {
    const ai = which === "ai";
    const value = (s: Seg, k: number): ReactNode => {
      if (!s.token) return <Fragment key={k}>{s.text}</Fragment>;
      // the occurrence's own text where the chat has it ("Ibu Dewi"), else the label's value
      const own = (raws && s.n < chatTokens ? raws[s.n] : undefined) ?? real(s.text);
      if (!ai) return <Real key={k} value={own ?? s.text} />;
      return <Token key={k} seg={s} raw={own} shown={shown > s.n} />;
    };
    return (
      <div data-testid={ai ? "ai-sent" : "ai-phone"} className="min-w-0" aria-labelledby={`ai-pane-${which}`} role="group">
        <div className="pane-h">
          <h3 id={`ai-pane-${which}`}>{ai ? a.sentPane : a.phonePane}</h3>
          <span>{ai ? a.sentNote : a.phoneNote}</span>
        </div>
        {bubbles.length > 0 && (
          <div
            ref={(el) => {
              scrollers.current[which] = el;
            }}
            onScroll={onScroll(which)}
            data-testid={ai ? "ai-chat" : undefined}
            aria-live="off"
            tabIndex={0}
            aria-label={ai ? a.chatSent : a.chatPhone}
            className="chat-scroll"
          >
            {/* the chat as WhatsApp shows it, on this phone and as sent: the same chat, labels in place of values */}
            <div className="chat" data-artefact="">
              <div className="chat-head">
                <div>
                  <b>{head ? head.senderSegs.map((x, k) => value(x, k)) : ai ? a.sentPane : a.phonePane}</b>
                  <span>{ai ? a.sentPane : a.phonePane}</span>
                </div>
              </div>
              <div className="chat-body">
                {bubbles.map((b) =>
                  b.system ? (
                    <p key={b.id} data-bubble="" className="chat-sys">
                      {b.segs.map((x, k) => value(x, k))}
                    </p>
                  ) : (
                    <div key={b.id} data-bubble="" className={cn("bub", isMine(b.sender) && "out")}>
                      {/* every message carries its sender, as the AI gets it (a name is a hidden detail too: the counter
                          counts only what the chat shows) */}
                      <span className="who">{b.senderSegs.map((x, k) => value(x, k))}</span>
                      <span className="bub-text">{b.segs.map((x, k) => value(x, k))}</span>
                      {b.time && <time>{b.time}</time>}
                    </div>
                  ),
                )}
              </div>
            </div>
          </div>
        )}
        {rows.length > 0 && (
          <div className="ai-receipt">
            <h4 className="small">{a.receipt}</h4>
            {/* the receipt as the AI gets it: its rows only, labels in place of values */}
            <div className="receipt" data-artefact="" data-testid={ai ? "ai-receipt" : undefined}>
              <dl className="receipt-rows">
                {rows.map((r) => (
                  <div key={r.k}>
                    <dt>{a.receiptKeys[r.k] ?? r.k}</dt>
                    <dd>{r.segs.map((x, k) => value(x, k))}</dd>
                  </div>
                ))}
              </dl>
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <section ref={ref} aria-labelledby="ai-sees-title" data-state={done ? "done" : "animating"} className="hs-block ai-sees">
      <div className="block-head">
        <div>
          <h2 id="ai-sees-title" className="app-h2">
            {a.title}
          </h2>
          {/* the count ticks up as the labels arrive: always the number of details visibly hidden. Its line is held from
              the first frame, so nothing moves when it appears (M11) */}
          {!empty && distinct > 0 && (
            <p aria-hidden={shown > 0 ? undefined : true} className={cn("small ai-sum", shown > 0 ? "" : "invisible")}>
              <span data-testid={shown > 0 ? "ai-hidden-count" : undefined}>{counter}</span>. {fmt(a.hiddenKinds, { list: kindList })}
            </p>
          )}
        </div>
        {!empty && distinct > 0 && replayButton}
      </div>

      {!empty && (
        <div className="compare">
          {pane("phone")}
          {pane("ai")}
        </div>
      )}

      {!empty && (
        // the request body as /api/extract receives it, word for word (U8 item 1)
        <details className="ai-exact">
          <summary className="textbtn">
            <Icon name="eye" size={16} />
            <span>{a.exact}</span>
          </summary>
          <p className="small">{a.exactNote}</p>
          {/* the request printed out: the body in mono (a literal machine text, like a fingerprint) */}
          <pre data-testid="ai-exact" tabIndex={0} aria-label={a.exactLabel}>
            <code>{exact}</code>
          </pre>
        </details>
      )}

      {empty ? (
        <p className="small ai-note">{a.empty}</p>
      ) : (
        // what is sent first (only the labelled text, and what the free plan means for it), then what the labels leave as is
        <p className="small ai-note">
          {a.provider} {a.notHidden} {windowed && `${fmt(a.windowed, windowed)} `}
          {receiptCount > 1 && a.receiptOnlyFirst}
        </p>
      )}

      <p role="status" className="sr-only">
        {done && distinct > 0 ? fmt(a.srDone, { hidden: counter }) : ""}
      </p>
    </section>
  );
}

/** On the phone side: the real value, marked as one that will be hidden. */
function Real({ value }: { value: string }) {
  return (
    <mark>
      <Breakable value={value} />
    </mark>
  );
}

/**
 * On the AI side: the real value, struck through in the red pen, until its label arrives (the morph); then only the
 * label, a mono chip in the petrol tint (`.lbl`, ruling R4). The struck value is decoration: drawn by CSS from a data
 * attribute (zero-width spaces where <Breakable> would break it), aria-hidden, never text. The label is the text from
 * the first frame, for screen readers and the page's text (U8).
 */
function Token({ seg, raw, shown }: { seg: Seg; raw?: string; shown: boolean }) {
  if (!shown && raw)
    return (
      <span className="tok-raw">
        <span aria-hidden="true" data-raw={breakSegments(raw).join("\u200b")} />
        <span className="sr-only">{seg.text}</span>
      </span>
    );
  return <span className={cn("lbl", raw && "gh-chip-in")}>{seg.text}</span>;
}

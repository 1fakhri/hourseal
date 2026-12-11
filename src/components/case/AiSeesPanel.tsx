"use client";
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode, type UIEvent } from "react";
import { ArrowCounterClockwise, CaretDown, DeviceMobile, EyeSlash, Robot } from "@phosphor-icons/react/dist/ssr";
import { fmt, t } from "@/i18n";
import { TOKEN_SRC, type ExtractionRequest } from "@/lib/ai/schema";
import { chatBubbles, hiddenByKind, receiptValue } from "@/lib/case/aiSees";
import { breakSegments } from "@/lib/case/breaks";
import type { TokenMap } from "@/lib/privacy/tokenize";
import { cn } from "@/ui/cn";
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
 * "What the AI sees" as a before and after: "On your phone" (the chat and receipt as they are on this device)
 * next to "Sent to the AI" (exactly what /api/extract receives: the tokenized chat and receipt), both as chat
 * bubbles with human times. Side by side on desktop, a toggle on phones. When the panel comes into view (or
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
  const [view, setView] = useState<Pane>("ai");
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
  // held in place (invisible) until the first morph has run, so nothing moves when it appears. On phones the icon only,
  // so the counter, Replay and "What's hidden?" stay on one line (M11: the first bubbles in the first screen)
  const replayButton = (phone: boolean) => (
    <button
      type="button"
      onClick={replay}
      title={phone ? a.replay : undefined}
      className={cn(
        "inline-flex min-h-12 items-center gap-1.5 rounded-control text-small font-medium text-accent-ink hover:bg-subtle",
        phone ? "-mx-2 min-w-12 justify-center" : "px-2",
        done || replays > 0 ? "" : "invisible",
      )}
    >
      <ArrowCounterClockwise size={20} aria-hidden="true" />
      <span className={phone ? "sr-only" : undefined}>{a.replay}</span>
    </button>
  );
  const isMine = (sender: string) => !!victim && (sender === victim || real(sender) === victim);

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
    const value = (s: Seg, k: number, small = false): ReactNode => {
      if (!s.token) return <Fragment key={k}>{s.text}</Fragment>;
      // the occurrence's own text where the chat has it ("Ibu Dewi"), else the label's value
      const own = (raws && s.n < chatTokens ? raws[s.n] : undefined) ?? real(s.text);
      if (!ai) return <Real key={k} value={own ?? s.text} />;
      return <Token key={k} seg={s} raw={own} shown={shown > s.n} small={small} />;
    };
    return (
      <div
        data-testid={ai ? "ai-sent" : "ai-phone"}
        className={cn("min-w-0 flex-col gap-3", view === which ? "flex" : "hidden md:flex")}
        aria-labelledby={`ai-pane-${which}`}
        role="group"
      >
        <h3
          id={`ai-pane-${which}`}
          // on phones the toggle shows which pane this is; the heading stays for screen readers (heading order)
          className="sr-only items-center gap-2 text-small font-semibold text-ink md:not-sr-only md:flex"
        >
          {ai ? <Robot size={20} aria-hidden="true" className="shrink-0 text-info" /> : <DeviceMobile size={20} aria-hidden="true" className="shrink-0 text-accent-ink" />}
          {ai ? a.sentPane : a.phonePane}
        </h3>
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
            className={cn("flex max-h-[480px] flex-col gap-2 overflow-y-auto rounded-control border p-3", ai ? "border-info/25 bg-info-wash/40" : "border-line bg-paper")}
          >
            {bubbles.map((b) =>
              b.system ? (
                <p key={b.id} data-bubble className="mx-auto max-w-[90%] rounded-full bg-subtle px-3 py-1 text-center text-caption text-ink-secondary">
                  {b.segs.map((x, k) => value(x, k))}
                </p>
              ) : (
                <div
                  data-bubble
                  key={b.id}
                  className={cn(
                    "flex max-w-[88%] flex-col gap-0.5 rounded-[14px] border px-3 py-2",
                    isMine(b.sender) ? "self-end rounded-br-[4px] border-accent/40 bg-accent-wash" : "self-start rounded-bl-[4px] border-line bg-surface",
                  )}
                >
                  <span className="text-caption font-semibold text-ink-secondary">{b.senderSegs.map((x, k) => value(x, k, true))}</span>
                  <span className="whitespace-pre-wrap text-[17px] leading-[26px] text-ink [overflow-wrap:anywhere]">{b.segs.map((x, k) => value(x, k))}</span>
                  <span className="self-end text-caption text-ink-secondary">{b.time}</span>
                </div>
              ),
            )}
          </div>
        )}
        {rows.length > 0 && (
          <div className="flex flex-col gap-2">
            <h4 className="text-small font-semibold text-ink-secondary">{a.receipt}</h4>
            <dl
              data-testid={ai ? "ai-receipt" : undefined}
              className={cn("grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 rounded-control border p-3 text-small", ai ? "border-info/25 bg-info-wash/40" : "border-line bg-paper")}
            >
              {rows.map((r) => (
                <div key={r.k} className="contents">
                  <dt className="text-ink-secondary">{a.receiptKeys[r.k] ?? r.k}</dt>
                  <dd className="min-w-0 text-ink [overflow-wrap:anywhere]">{r.segs.map((x, k) => value(x, k))}</dd>
                </div>
              ))}
            </dl>
          </div>
        )}
      </div>
    );
  };

  return (
    <section
      ref={ref}
      aria-labelledby="ai-sees-title"
      data-state={done ? "done" : "animating"}
      className="flex flex-col gap-4 rounded-panel border border-line bg-surface p-5 md:p-6 lg:w-[960px] lg:max-w-[calc(100vw-64px)] lg:self-center"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-full bg-info-wash text-info">
            <EyeSlash size={20} aria-hidden="true" />
          </span>
          <div className="flex flex-col gap-1">
            <h2 id="ai-sees-title">{a.title}</h2>
            {/* on a phone one line, so the first bubbles are in the first screen (UI gate 2, M11) */}
            <p className="text-small text-ink-secondary md:hidden">{a.leadShort}</p>
            <p className="hidden text-small text-ink-secondary md:block">{a.lead}</p>
          </div>
        </div>
        {/* ticks up as the labels arrive: always the number of details visibly hidden. Its place is held from the
            first frame, so nothing moves when it appears (M11) */}
        {distinct > 0 && (
          <div className="hidden shrink-0 items-center gap-1 md:flex">
            <span
              data-testid={shown > 0 ? "ai-hidden-count" : undefined}
              aria-hidden={shown > 0 ? undefined : true}
              className={cn("rounded-full bg-info-wash px-3 py-1 text-small font-medium tabular-nums text-info", shown > 0 ? "" : "invisible")}
            >
              {counter}
            </span>
            {replayButton(false)}
          </div>
        )}
      </div>

      {!empty && (
        // wide screens: the notes as a list, the hidden kinds' line held in place before it fills in (M11)
        <ul className="hidden flex-col gap-1 text-small text-ink-secondary md:flex">
          {distinct > 0 && <li className={done ? undefined : "invisible"} aria-hidden={done ? undefined : true}>{fmt(a.hiddenKinds, { list: kindList })}</li>}
          <li>{a.notHidden}</li>
          {windowed && <li>{fmt(a.windowed, windowed)}</li>}
          <li>{a.provider}</li>
        </ul>
      )}

      {!empty && (
        // phones: the counter and "What's hidden?" beside the toggle, the notes behind the disclosure (M11)
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 md:hidden">
          {distinct > 0 && (
            <span data-testid={shown > 0 ? "ai-hidden-count-phone" : undefined} className={cn("text-small font-medium tabular-nums text-info", shown > 0 ? "" : "invisible")}>
              {counter}
            </span>
          )}
          {distinct > 0 && replayButton(true)}
          <details className="group text-small text-ink-secondary">
            <summary className="inline-flex min-h-12 cursor-pointer items-center font-medium text-accent-ink">{a.whatsHidden}</summary>
            <ul className="flex flex-col gap-1 pb-2">
              {distinct > 0 && <li>{fmt(a.hiddenKinds, { list: kindList })}</li>}
              <li>{a.notHidden}</li>
              {windowed && <li>{fmt(a.windowed, windowed)}</li>}
              <li>{a.provider}</li>
            </ul>
          </details>
        </div>
      )}

      {!empty && (
        <div role="group" aria-label={a.toggle} className="grid grid-cols-2 gap-1 rounded-control border border-line bg-subtle p-1 md:hidden">
          {(["phone", "ai"] as const).map((p) => (
            <button
              key={p}
              type="button"
              aria-pressed={view === p}
              onClick={() => setView(p)}
              className={cn(
                "flex min-h-12 items-center justify-center gap-2 rounded-[8px] px-2 text-small font-medium transition-colors duration-150",
                view === p ? "bg-surface text-ink shadow-[0_1px_2px_rgba(28,25,23,0.08)]" : "text-ink-secondary hover:text-ink",
              )}
            >
              {p === "ai" ? <Robot size={20} aria-hidden="true" className="shrink-0" /> : <DeviceMobile size={20} aria-hidden="true" className="shrink-0" />}
              {p === "ai" ? a.sentPane : a.phonePane}
            </button>
          ))}
        </div>
      )}

      {!empty && (
        <div className="grid gap-5 md:grid-cols-2">
          {pane("phone")}
          {pane("ai")}
          {/* under the AI pane: the request body as /api/extract receives it, word for word (U8 item 1) */}
          <details className={cn("group/exact min-w-0 flex-col gap-2 text-small md:col-start-2", view === "ai" ? "flex" : "hidden md:flex")}>
            <summary className="-ml-2 inline-flex min-h-12 cursor-pointer list-none items-center gap-1.5 self-start rounded-control px-2 font-medium text-accent-ink hover:bg-subtle [&::-webkit-details-marker]:hidden">
              <CaretDown size={20} aria-hidden="true" className="transition-transform duration-150 group-open/exact:rotate-180" />
              {a.exact}
            </summary>
            <p className="text-ink-secondary">{a.exactNote}</p>
            <pre
              data-testid="ai-exact"
              tabIndex={0}
              aria-label={a.exactLabel}
              className="max-h-80 overflow-y-auto whitespace-pre-wrap break-words rounded-control border border-info/25 bg-info-wash/40 p-3 text-caption text-ink"
            >
              <code>{exact}</code>
            </pre>
          </details>
        </div>
      )}

      {receiptCount > 1 && <p className="text-small text-ink-secondary">{a.receiptOnlyFirst}</p>}
      {empty && <p className="text-small text-ink-secondary">{a.empty}</p>}

      <p role="status" className="sr-only">
        {done && distinct > 0 ? fmt(a.srDone, { hidden: counter }) : ""}
      </p>
    </section>
  );
}

/** On the phone side: the real value, marked as one that will be hidden. */
function Real({ value }: { value: string }) {
  return (
    <mark className="rounded-[4px] bg-accent-wash px-0.5 font-medium text-ink">
      <Breakable value={value} />
    </mark>
  );
}

/**
 * On the AI side: the real value, struck through, until its label arrives (the morph); then only the label. The
 * struck value is decoration: drawn by CSS from a data attribute (zero-width spaces where <Breakable> would break it),
 * aria-hidden, never text. The label is the text from the first frame, for screen readers and the page's text (U8).
 */
function Token({ seg, raw, shown, small = false }: { seg: Seg; raw?: string; shown: boolean; small?: boolean }) {
  if (!shown && raw)
    return (
      <span className="rounded-[4px] bg-check-wash px-0.5 text-ink line-through decoration-ink-secondary">
        <span aria-hidden="true" data-raw={breakSegments(raw).join("\u200b")} className="before:content-[attr(data-raw)]" />
        <span className="sr-only">{seg.text}</span>
      </span>
    );
  return (
    <span
      className={cn(
        "whitespace-nowrap rounded-[6px] border border-info/30 bg-info-wash font-semibold text-info",
        small ? "px-1 text-caption" : "px-1.5 text-[17px] leading-[24px]",
        raw && "gh-chip-in",
      )}
    >
      {seg.text}
    </span>
  );
}

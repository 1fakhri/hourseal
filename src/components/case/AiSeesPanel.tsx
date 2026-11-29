"use client";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { EyeSlash } from "@phosphor-icons/react/dist/ssr";
import { fmt, t } from "@/i18n";
import { TOKEN_SRC } from "@/lib/ai/schema";
import type { TokenMap } from "@/lib/privacy/tokenize";
import { cn } from "@/ui/cn";

const a = t.evidence.aiSees;
const SPLIT = new RegExp(`(${TOKEN_SRC})`, "g");
const IS_TOKEN = new RegExp(`^${TOKEN_SRC}$`);
const HEADER = /^(m\d+ \| [^|]+ \| )/;
const STAGGER_MS = 60;
const MAX_STEPS = 40;

type Seg = { text: string; token: boolean; n: number };

/** Splits sent text into plain runs and tokens; tokens are numbered in reading order for the morph. */
function segments(text: string, counter: { n: number }): Seg[] {
  return text.split(SPLIT).filter((s) => s !== "").map((s) => (IS_TOKEN.test(s) ? { text: s, token: true, n: counter.n++ } : { text: s, token: false, n: -1 }));
}

function Token({ seg, raw, shown }: { seg: Seg; raw?: string; shown: boolean }) {
  if (!shown && raw) {
    return <span className="rounded-[4px] bg-check-wash px-0.5 text-ink">{raw}</span>;
  }
  return (
    <span className={cn("rounded-[6px] border border-info/30 bg-info-wash px-1 font-semibold text-info", raw && "gh-chip-in")}>
      {seg.text}
    </span>
  );
}

/**
 * Exactly what /api/extract will receive: the tokenized chat and receipt fields. When it first comes into
 * view, each identifier is shown as it is on the device and then morphs into its token chip one by one
 * (180 ms, 60 ms apart); afterwards only the tokens are in the page. Reduced motion: no stagger.
 */
export function AiSeesPanel({
  chat,
  receipt,
  map,
  windowed,
  receiptCount,
}: {
  chat: string;
  receipt: Record<string, string>;
  map: TokenMap;
  windowed?: { kept: number; total: number };
  receiptCount: number;
}) {
  const ref = useRef<HTMLElement>(null);
  const key = chat + "\u0000" + JSON.stringify(receipt);
  const { lines, rows, total, distinct, byKind } = useMemo(() => {
    const counter = { n: 0 };
    const lines = chat ? chat.split("\n").map((l) => segments(l, counter)) : [];
    const rows = Object.entries(receipt).map(([k, v]) => ({ k, segs: segments(v, counter) }));
    // every distinct token of every kind is one hidden detail
    const all = new Set<string>();
    for (const s of [...lines.flat(), ...rows.flatMap((r) => r.segs)]) if (s.token) all.add(s.text);
    const byKind = new Map<string, number>();
    for (const tok of all) {
      const k = tok.slice(1, tok.lastIndexOf("-"));
      byKind.set(k, (byKind.get(k) ?? 0) + 1);
    }
    return { lines, rows, total: counter.n, distinct: all.size, byKind };
  }, [chat, receipt]);

  // the morph runs once per payload, when the panel is first seen
  const [run, setRun] = useState<{ key: string; shown: number } | null>(null);
  const [seenKey, setSeenKey] = useState<string | null>(null);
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
    if (seenKey !== key) return;
    if (total === 0 || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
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
  }, [seenKey, key, total]);

  const shown = run?.key === key ? run.shown : 0;
  const done = shown >= total;
  const hidden = distinct === 1 ? a.hiddenOne : fmt(a.hidden, { n: distinct });
  const kindList = [...byKind].map(([k, n]) => `${a.kinds[k] ?? k}${n > 1 ? ` (${n})` : ""}`).join(", ");
  const raw = (s: Seg) => (shown > s.n ? undefined : map.get(s.text)?.value);

  return (
    <section ref={ref} aria-labelledby="ai-sees-title" data-state={done ? "done" : "animating"} className="flex flex-col gap-4 rounded-panel border border-line bg-surface p-5 md:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-full bg-info-wash text-info">
            <EyeSlash size={20} aria-hidden="true" />
          </span>
          <div className="flex flex-col gap-1">
            <h2 id="ai-sees-title">{a.title}</h2>
            <p className="text-small text-ink-secondary">{a.lead}</p>
          </div>
        </div>
        {/* the count shows once the labels are on screen, so it always matches what is visibly hidden */}
        {done && distinct > 0 && <span className="rounded-full bg-info-wash px-3 py-1 text-small font-medium text-info">{hidden}</span>}
      </div>

      {done && distinct > 0 && <p className="text-small text-ink-secondary">{fmt(a.hiddenKinds, { list: kindList })}</p>}
      {(lines.length > 0 || rows.length > 0) && <p className="text-small text-ink-secondary">{a.notHidden}</p>}

      {windowed && <p className="text-small text-ink-secondary">{fmt(a.windowed, windowed)}</p>}

      {lines.length > 0 && (
        <div className="flex flex-col gap-2">
          <h3 className="text-small font-semibold text-ink-secondary">{a.chat}</h3>
          <div
            data-testid="ai-chat"
            aria-live="off"
            tabIndex={0}
            aria-label={a.chat}
            className="max-h-[360px] overflow-y-auto rounded-control border border-line bg-paper p-3 font-mono text-[14px] leading-6 text-ink whitespace-pre-wrap [overflow-wrap:anywhere] md:max-h-[420px]"
          >
            {lines.map((segs, i) => (
              <Fragment key={i}>
                {i > 0 && "\n"}
                {segs.map((s, j) => {
                  if (s.token) return <Token key={j} seg={s} raw={raw(s)} shown={shown > s.n} />;
                  const m = j === 0 ? HEADER.exec(s.text) : null;
                  return m ? (
                    <Fragment key={j}>
                      <span className="text-ink-secondary">{m[1]}</span>
                      {s.text.slice(m[1].length)}
                    </Fragment>
                  ) : (
                    <Fragment key={j}>{s.text}</Fragment>
                  );
                })}
              </Fragment>
            ))}
          </div>
        </div>
      )}

      {rows.length > 0 && (
        <div className="flex flex-col gap-2">
          <h3 className="text-small font-semibold text-ink-secondary">{a.receipt}</h3>
          <dl data-testid="ai-receipt" className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 rounded-control border border-line bg-paper p-3 text-small">
            {rows.map((r) => (
              <div key={r.k} className="contents">
                <dt className="text-ink-secondary">{a.receiptKeys[r.k] ?? r.k}</dt>
                <dd className="min-w-0 font-mono text-[14px] [overflow-wrap:anywhere]">
                  {r.segs.map((s, j) => (s.token ? <Token key={j} seg={s} raw={raw(s)} shown={shown > s.n} /> : <Fragment key={j}>{s.text}</Fragment>))}
                </dd>
              </div>
            ))}
          </dl>
          {receiptCount > 1 && <p className="text-small text-ink-secondary">{a.receiptOnlyFirst}</p>}
        </div>
      )}

      {lines.length === 0 && rows.length === 0 && <p className="text-small text-ink-secondary">{a.empty}</p>}

      <p role="status" className="sr-only">
        {done && distinct > 0 ? fmt(a.srDone, { hidden }) : ""}
      </p>
    </section>
  );
}

"use client";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import {
  CaretDown,
  CaretUp,
  CheckCircle,
  FileArrowUp,
  Info,
  Lock,
  Plus,
  Question,
  WarningOctagon,
} from "@phosphor-icons/react/dist/ssr";
import { fmt, t } from "@/i18n";
import { Button } from "@/ui/Button";
import { StatusBadge } from "@/ui/StatusBadge";
import { cn } from "@/ui/cn";
import { Rosette } from "@/components/seal/Rosette";
import { useHydrated, useTouch } from "@/ui/client";
import { sha256Hex } from "@/lib/evidence/hash";
import { manifestSha256 } from "@/lib/pack/manifest";
import type { PublicPack } from "@/lib/verify/pack";
import { formatSize, formatUtc, judgeFile, type Verdict as FileVerdict } from "@/lib/verify/match";
import { packTitle, sealedLocal } from "@/lib/verify/title";
import { proves, verdict, type Verdict, type VerdictKind } from "@/lib/verify/verdict";

const k = t.verify;

type Stamp =
  | { state: "checking" }
  | { state: "ok"; tsaTime: string; tsa: string; authority: string }
  | { state: "failed"; why: string };

type Row = {
  id: number;
  name: string;
  size: number;
  sha256?: string;
  verdict?: FileVerdict;
  /** The file could not be read or hashed: no claim either way. */
  unreadable?: boolean;
};


export function VerifyDrop({ pack }: { pack: PublicPack }) {
  const [stamp, setStamp] = useState<Stamp>({ state: "checking" });
  const [rows, setRows] = useState<Row[]>([]);
  const [over, setOver] = useState(false);
  const hydrated = useHydrated();
  const touch = useTouch();
  const nextId = useRef(1);
  const input = useRef<HTMLInputElement>(null);
  const verdictRef = useRef<HTMLDivElement>(null);
  const uid = useId();
  const sealed = pack.manifest.files;

  useEffect(() => {
    let live = true;
    (async () => {
      try {
        // The record must hash to the fingerprint the timestamp covers, then the token must verify offline.
        if ((await manifestSha256(pack.manifest)) !== pack.manifestSha256) {
          throw new Error("The sealed record does not match its fingerprint.");
        }
        const { verifyTimestamp } = await import("@/lib/tsa/verify");
        const r = await verifyTimestamp(pack.tsr, pack.manifestSha256);
        if (!live) return;
        if (r.ok && r.tsaTime)
          setStamp({
            state: "ok",
            tsaTime: r.tsaTime.toISOString(),
            tsa: r.tsa ?? pack.tsa,
            authority: r.authority ?? r.tsa ?? pack.tsa,
          });
        else setStamp({ state: "failed", why: r.reason ?? "The timestamp could not be verified." });
      } catch (e) {
        if (live) setStamp({ state: "failed", why: e instanceof Error ? e.message : "The timestamp could not be verified." });
      }
    })();
    return () => {
      live = false;
    };
  }, [pack]);

  // A file dropped outside the zone must never make the browser open it and leave the page.
  useEffect(() => {
    const stop = (e: Event) => e.preventDefault();
    window.addEventListener("dragover", stop);
    window.addEventListener("drop", stop);
    return () => {
      window.removeEventListener("dragover", stop);
      window.removeEventListener("drop", stop);
    };
  }, []);

  const check = useCallback(
    async (list: FileList | File[]) => {
      const files = Array.from(list);
      if (!files.length) return;
      const fresh: Row[] = files.map((f) => ({ id: nextId.current++, name: f.name, size: f.size }));
      // each drop is its own check: it replaces the previous batch (U9), so the verdict, the rows and the sealed-files
      // list count only these files. A late result from an earlier batch matches no row id and is dropped.
      setRows(fresh);
      // the verdict sits at the top: bring it into view (results are right under it)
      requestAnimationFrame(() => verdictRef.current?.scrollIntoView({ block: "nearest" }));
      const results = await Promise.all(
        files.map(async (f): Promise<Partial<Row>> => {
          try {
            const sha256 = await sha256Hex(f);
            return { sha256, verdict: judgeFile({ sha256, size: f.size, type: f.type }, sealed) };
          } catch {
            return { unreadable: true };
          }
        }),
      );
      // the same file twice in one drop is listed and checked once: identical content (sha256) only, never metadata,
      // so a tampered copy with the same name, size and modified time is still checked
      const first = new Set<string>();
      const dup = new Set<number>();
      results.forEach((p, i) => {
        if (!p.sha256) return;
        if (first.has(p.sha256)) dup.add(fresh[i].id);
        else first.add(p.sha256);
      });
      const patch = new Map(fresh.map((row, i) => [row.id, results[i]]));
      setRows((r) => r.filter((x) => !dup.has(x.id)).map((x) => (patch.has(x.id) ? { ...x, ...patch.get(x.id) } : x)));
    },
    [sealed],
  );

  const ok = stamp.state === "ok";
  const done = rows.filter((r) => r.verdict || r.unreadable);
  const unchanged = done.filter((r) => r.verdict?.status === "unchanged");
  const unreadable = done.filter((r) => r.unreadable);
  const different = done.filter((r) => r.verdict?.status === "different");
  const matched = new Set(unchanged.map((r) => (r.verdict as { label: string }).label));
  const unchecked = sealed.filter((f) => !matched.has(f.name));
  const v = verdict({
    unchanged: unchanged.length,
    different: different.length,
    unreadable: unreadable.length,
    pending: rows.length - done.length,
    seal: stamp.state,
    sealed: sealed.length,
    matched: matched.size,
    names: different.map((r) => r.name),
  });
  const p = proves({
    seal: stamp.state,
    kind: v.kind,
    unchanged: unchanged.length,
    different: different.length,
    unreadable: unreadable.length,
    time: ok ? formatUtc(stamp.tsaTime) : undefined,
    authority: ok ? stamp.authority : undefined,
  });

  const summary = !done.length
    ? ""
    : fmt(k.summary, {
        n: done.length === 1 ? k.verdict.file : fmt(k.verdict.files, { n: done.length }),
        unchanged: unchanged.length,
        word: ok ? k.summaryWord.ok : k.summaryWord.unconfirmed,
        different: different.length,
        unreadable: unreadable.length ? fmt(k.summaryUnreadable, { n: unreadable.length }) : "",
      });

  const choose = (
    <input
      ref={input}
      type="file"
      multiple
      aria-label={k.drop.chooseLabel}
      className="sr-only"
      tabIndex={-1}
      disabled={!hydrated}
      onChange={(e) => {
        if (e.target.files) void check(e.target.files);
        e.target.value = "";
      }}
    />
  );

  // the seal's state: green and whole when every file checked matches, broken in red when one differs, grey when the
  // timestamp did not verify; the brand's ink while nothing is checked yet
  const sealState: SealState =
    stamp.state === "failed" ? "failed" : v.kind === "different" ? "broken" : v.kind === "unchanged" && ok ? "whole" : "waiting";

  return (
    <div className="vfy">
      <div className="vfy-main flex flex-col gap-8">
        <div className="vfy-top">
          <div className="flex min-w-0 flex-col gap-3">
            <h1>{k.title}</h1>
            {/* the neutral case title (no personal data): the kind of payment, the country and when it was sealed. The
                time only once the timestamp verified, and the time it proves (U3): never while checking or after it failed */}
            <p data-testid="pack-title" className="font-medium tabular-nums text-ink">
              {stamp.state === "ok" ? packTitle({ manifest: pack.manifest, tsaTime: stamp.tsaTime }) : packTitle(pack, false)}
            </p>
          </div>
          {/* below 1080 the seal sits beside the title, small; from 1080 it is large in its own column */}
          <SealFigure hash={pack.manifestSha256} state={sealState} size={104} className="lg:hidden" />
          {/* the lead runs the full width under both, so a 390 phone doesn't squeeze it beside the seal */}
          <p className="col-span-2 mt-3 text-ink-2">{k.lead}</p>
        </div>

        {choose}
        <p role="status" aria-live="polite" className="sr-only">
          {summary}
        </p>

        {rows.length > 0 ? (
          <section aria-label={k.resultsLabel} className="flex flex-col gap-4">
            <VerdictBanner ref={verdictRef} v={v} onMore={() => input.current?.click()} disabled={!hydrated} />
            <ul className="vfy-rows" aria-label={k.resultsLabel}>
              {rows.map((r) => (
                <ResultRow key={r.id} row={r} stamp={stamp} />
              ))}
            </ul>
          </section>
        ) : (
          <section aria-labelledby={`${uid}-drop`}>
            {/* the drop zone: the one dashed outline on the page (a target, not a card), the action inside it */}
            <div
              onDragOver={(e) => {
                e.preventDefault();
                if (hydrated) setOver(true);
              }}
              onDragLeave={() => setOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setOver(false);
                if (hydrated) void check(e.dataTransfer.files);
              }}
              aria-disabled={!hydrated || undefined}
              data-over={over || undefined}
              className={cn(
                "flex flex-col items-center gap-4 rounded-[10px] border-[1.5px] border-dashed px-5 py-8 text-center transition-colors duration-150 md:py-10",
                over ? "border-brand bg-white" : "border-disabled-ink",
              )}
            >
              <FileArrowUp size={32} aria-hidden="true" className="text-brand" />
              <div className="flex flex-col gap-1">
                <h2 id={`${uid}-drop`}>{touch ? k.drop.titleTouch : k.drop.title}</h2>
                <p className="mx-auto text-small text-ink-2">{k.drop.body}</p>
              </div>
              <Button disabled={!hydrated} onClick={() => input.current?.click()} className="w-full sm:w-auto">
                {hydrated ? k.drop.choose : k.drop.loading}
              </Button>
              {/* the lock in the line, before the first word, so it stays with the centred text when it wraps (U6 item 11) */}
              <p data-privacy-line className="text-balance text-center text-small text-ink-2">
                <Lock size={20} aria-hidden="true" className="mr-2 inline-block align-[-5px]" />
                {k.drop.privacy}
              </p>
            </div>
          </section>
        )}

        <TimestampSection pack={pack} stamp={stamp} />

        {/* what was sealed: before any drop (all "Not checked yet") and while some are unchecked; gone once every file matched */}
        {unchecked.length > 0 && (
          <section aria-labelledby={`${uid}-sealed`} className="flex flex-col gap-2">
            <h2 id={`${uid}-sealed`}>{k.sealedFiles}</h2>
            <p className="text-small text-ink-2">{fmt(k.sealedNotChecked, { matched: matched.size, total: sealed.length })}</p>
            <ul className="vfy-rows mt-1">
              {unchecked.map((f) => (
                <li key={f.name} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                  <span className="flex flex-col">
                    <span className="font-medium">{f.name}</span>
                    <span className="text-small text-ink-2">{fmt(k.kindSize, { kind: k.kind[f.kind], size: formatSize(f.size) })}</span>
                  </span>
                  <StatusBadge status="needs-check" label={k.notCheckedYet} />
                </li>
              ))}
            </ul>
          </section>
        )}

        {/* what this proves, and what it doesn't: plain text, two short paragraphs under one heading */}
        <section aria-labelledby={`${uid}-proves`} className="flex flex-col gap-4 border-t border-line pt-6">
          <h2 id={`${uid}-proves`}>{k.provesTitle}</h2>
          <div className="grid gap-5 md:grid-cols-2">
            <div className="flex flex-col gap-1">
              {/* green only once a checked file matched (the seal is whole): before a drop it says what a match would prove */}
              <h3 data-testid="proves-heading" className={cn("text-[19px] leading-7", p.tone === "ok" && sealState === "whole" ? "text-ok" : "text-ink")}>
                {p.title}
              </h3>
              <p data-testid="proves-body">{p.body}</p>
            </div>
            <div className="flex flex-col gap-1">
              <h3 className="text-[19px] leading-7">{k.notProvesTitle}</h3>
              <p>{k.notProves}</p>
            </div>
          </div>
        </section>
      </div>

      <div className="vfy-aside max-lg:hidden">
        <SealFigure hash={pack.manifestSha256} state={sealState} size={280} caption />
      </div>
    </div>
  );
}

type SealState = "waiting" | "whole" | "broken" | "failed";

/** The seal's inks per state: the brand's, green (whole), signal red (broken), the disabled grey (not confirmed). */
const SEAL_INK: Record<SealState, [string, string]> = {
  waiting: ["#0F5C5A", "#8FB3AA"],
  whole: ["#1E7A4C", "#8CC3A5"],
  broken: ["#C4321F", "#E5A99F"],
  failed: ["#5D6F74", "#B9C5C2"],
};

/**
 * The large rosette drawn from the sealed manifest's SHA-256, the same seal the sealer's documents carry. It turns
 * green once every checked file matches (drawn in again, once), and breaks along a visible crack in red when one does
 * not. A picture of the state the words already say: its caption says it too.
 */
function SealFigure({ hash, state, size, caption = false, className }: { hash: string; state: SealState; size: number; caption?: boolean; className?: string }) {
  const [ink, ink2] = SEAL_INK[state];
  const words = k.seal[state];
  return (
    <figure className={cn("m-0 flex flex-col items-center gap-2", className)}>
      <span role="img" aria-label={words} className="vfy-seal block" style={{ width: size, height: size }}>
        <Rosette key={state} hash={hash} variant={size < 120 ? "stamp" : "full"} size={size} ink={ink} ink2={ink2} broken={state === "broken"} animate={state === "whole"} />
      </span>
      {caption && (
        <figcaption aria-hidden="true" className={cn("vfy-seal-cap", state === "broken" ? "text-red" : state === "whole" ? "text-ok" : undefined)}>
          {words}
        </figcaption>
      )}
    </figure>
  );
}

const TONE: Record<Exclude<VerdictKind, "none">, { Icon: typeof CheckCircle; ink: string; alert?: true }> = {
  unchanged: { Icon: CheckCircle, ink: "text-ok" },
  different: { Icon: WarningOctagon, ink: "text-red" },
  unconfirmed: { Icon: WarningOctagon, ink: "text-red", alert: true },
  unreadable: { Icon: Question, ink: "text-needs" },
  checking: { Icon: Info, ink: "text-ink-2" },
};

/**
 * The overall verdict at the top of the results: the icon and the headline in the verdict's ink, then the words in ink
 * (never a bar, never a tinted box), with the collapsed drop zone ("Check more files").
 */
function VerdictBanner({ v, onMore, disabled, ref }: { v: Verdict; onMore: () => void; disabled: boolean; ref: React.Ref<HTMLDivElement> }) {
  if (v.kind === "none") return null;
  // its colour is in the headline and the seal, never a bar (taste-8 ruling 3)
  const { Icon, ink, alert } = TONE[v.kind];
  return (
    <div
      ref={ref}
      data-testid="verdict"
      data-verdict={v.kind}
      role={alert ? "alert" : undefined}
      className="gh-fade flex scroll-mt-24 flex-col gap-4 py-1 sm:flex-row sm:items-start sm:justify-between"
    >
      <div className="flex min-w-0 flex-1 items-start gap-3">
        <Icon size={28} aria-hidden="true" className={cn("mt-0.5 shrink-0", ink)} />
        <div className="flex min-w-0 flex-col gap-1">
          {/* the headline, then its own explanation; a file that is fine is said on its own row in the list below,
              never between them (taste-9 ruling 7). Only a note that is no file's row (an unreadable one) follows */}
          <h2 className={cn("text-[22px] leading-8", ink)}>{v.headline}</h2>
          {v.detail && <p className="text-ink">{v.detail}</p>}
          {v.others
            ?.filter((o) => o.tone !== "ok")
            .map((o) => (
              <p key={o.text} className="flex items-center gap-2 font-medium text-ink">
                <Question size={20} aria-hidden="true" className="shrink-0 text-needs" />
                {o.text}
              </p>
            ))}
        </div>
      </div>
      <Button variant="secondary" disabled={disabled} onClick={onMore} className="w-full shrink-0 sm:w-auto">
        <Plus size={20} aria-hidden="true" className="shrink-0" />
        {k.drop.more}
      </Button>
    </div>
  );
}

/** The sealed record: when, by whom, and whether the signature checked out in this browser. Rows on rules. */
function TimestampSection({ pack, stamp }: { pack: PublicPack; stamp: Stamp }) {
  const replaces = pack.manifest.prevPackId !== null;
  return (
    <section className="flex flex-col gap-3" role="region" aria-labelledby="stamp-h">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id="stamp-h">{k.record}</h2>
        <span role="status">
          {stamp.state === "checking" && <StatusBadge status="info" label={k.stamp.checking} />}
          {stamp.state === "ok" && <StatusBadge status="ok" label={k.stamp.ok} />}
          {stamp.state === "failed" && <StatusBadge status="mismatch" label={k.stamp.failed} />}
        </span>
      </div>

      {stamp.state === "failed" ? (
        <div className="flex flex-col gap-1 py-0.5">
          <p className="flex items-center gap-2 font-medium text-red">
            <WarningOctagon size={20} aria-hidden="true" className="shrink-0" /> {k.failedTitle}
          </p>
          <p className="text-ink">{k.failedBody}</p>
        </div>
      ) : (
        <dl className="grid border-y border-line sm:grid-cols-2 sm:gap-x-8">
          <div className="py-3 max-sm:border-b max-sm:border-line">
            <dt className="text-small text-ink-2">{k.sealedAt}</dt>
            {/* the sealer's local time first (m12), UTC under it */}
            <dd data-testid="tsa-time" className="font-medium tabular-nums">
              {stamp.state === "ok" ? (
                <>
                  {sealedLocal({ manifest: pack.manifest, tsaTime: stamp.tsaTime }).time}
                  <span className="ml-1.5 text-small font-normal text-ink-2">{sealedLocal(pack).zone}</span>
                </>
              ) : (
                <span className="text-ink-2">{k.checking}</span>
              )}
            </dd>
            {stamp.state === "ok" && (
              <dd data-testid="tsa-time-utc" className="text-small tabular-nums text-ink-2">
                {fmt(k.utcLine, { time: formatUtc(stamp.tsaTime) })}
              </dd>
            )}
          </div>
          <div className="py-3">
            <dt className="text-small text-ink-2">{k.authority}</dt>
            <dd className="font-medium">
              {stamp.state === "ok" ? (
                <>
                  <span data-testid="tsa-name">{fmt(k.authorityValue, { name: stamp.authority })}</span>
                  {/* the certificate's own name (a raw CN) only on request (taste-8 ruling 15) */}
                  <details className="tsa-cert text-small font-normal text-ink-2">
                    <summary>{k.certificate}</summary>
                    <span data-testid="tsa-cn" className="block [overflow-wrap:anywhere]">
                      {stamp.tsa}
                    </span>
                  </details>
                </>
              ) : (
                <span className="text-ink-2">{k.checking}</span>
              )}
            </dd>
          </div>
        </dl>
      )}

      {/* the version closes the same paragraph: alone under it, "Version 1" read as an orphan (taste-8, in-20) */}
      <p className="text-small text-ink-2">
        {k.explainer} {stamp.state === "ok" ? k.sigOk : stamp.state === "failed" ? k.sigFailed : k.sigChecking} {fmt(k.version, { v: pack.version })}
        {replaces ? <>. {k.replaces}</> : "."}
      </p>
    </section>
  );
}

function ResultRow({ row, stamp }: { row: Row; stamp: Stamp }) {
  const [open, setOpen] = useState(false);
  const v = row.verdict;
  const sealOk = stamp.state === "ok";
  const panelId = useId();
  const r = k.row;
  return (
    // a row between rules; a file that differs says so in words, its status in red (never a bar: taste-8 ruling 3)
    <li data-status={v?.status ?? (row.unreadable ? "unreadable" : "checking")} className={cn("gh-fade flex flex-col gap-2", v?.status === "different" && "gh-shake")}>
      {/* the status in one place on every row: under the name on a phone, at the right from 640 (taste-9 verdict) */}
      <div className="flex flex-col items-start gap-1 sm:flex-row sm:justify-between sm:gap-x-4">
        <span className="flex min-w-0 flex-col">
          <span className="font-medium [overflow-wrap:anywhere]">{row.name}</span>
          <span className="text-small text-ink-2">
            {v?.status === "unchanged" ? fmt(r.meta, { size: formatSize(row.size), what: fmt(r.matches, { label: v.label }) }) : formatSize(row.size)}
          </span>
        </span>
        {!v && !row.unreadable && <StatusBadge status="info" label={r.checking} />}
        {row.unreadable && <StatusBadge status="needs-check" label={r.unreadable} />}
        {v?.status === "unchanged" && sealOk && <StatusBadge status="ok" label={r.unchanged} />}
        {v?.status === "unchanged" && !sealOk && (
          <StatusBadge status="needs-check" label={stamp.state === "failed" ? r.matchesSealFailed : r.matchesSealChecking} />
        )}
        {v?.status === "different" && <StatusBadge status="mismatch" label={r.different} />}
      </div>

      {v?.status === "different" && (
        <>
          {/* a disclosure on a status row: a neutral text button, never a second semantic colour */}
          <button
            type="button"
            className="btn btn-text self-start text-small text-ink"
            aria-expanded={open}
            aria-controls={panelId}
            onClick={() => setOpen((o) => !o)}
          >
            {open ? r.hide : r.show}
            {open ? <CaretUp size={20} aria-hidden="true" className="shrink-0" /> : <CaretDown size={20} aria-hidden="true" className="shrink-0" />}
          </button>
          <div id={panelId} hidden={!open} className="flex flex-col gap-3 text-small">
            {open && (
              <>
                <Fingerprint label={r.yours} value={row.sha256 ?? r.unreadableHash} />
                {v.closest ? (
                  <Fingerprint label={fmt(r.closest, { name: v.closest.name, why: v.why ?? "" })} value={v.closest.sha256} />
                ) : (
                  <p className="text-ink-2">{r.none}</p>
                )}
              </>
            )}
          </div>
        </>
      )}
    </li>
  );
}

/** A fingerprint: a standalone identifier in the mono, 32 digits a line, on the ground. */
function Fingerprint({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-small text-ink-2">{label}</span>
      <code className="max-w-[calc(32ch+0.64em)] select-all font-mono text-[14px] leading-[22px] tracking-[0.02em] text-ink" style={{ wordBreak: "break-all" }}>
        {value}
      </code>
    </div>
  );
}

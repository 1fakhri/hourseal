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
  SealCheck,
  WarningOctagon,
  XCircle,
} from "@phosphor-icons/react/dist/ssr";
import { fmt, t } from "@/i18n";
import { Button } from "@/ui/Button";
import { Panel } from "@/ui/Panel";
import { StatusBadge } from "@/ui/StatusBadge";
import { cn } from "@/ui/cn";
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

  return (
    <>
      <div className="flex flex-col gap-3">
        <h1>{k.title}</h1>
        {/* the neutral case title (no personal data): the country, the kind of payment and when it was sealed. The time
            only once the timestamp verified, and the time it proves (U3): never while it is checking or after it failed */}
        <p data-testid="pack-title" className="font-medium tabular-nums text-ink">
          {stamp.state === "ok" ? packTitle({ manifest: pack.manifest, tsaTime: stamp.tsaTime }) : packTitle(pack, false)}
        </p>
        <p className="text-ink-secondary">{k.lead}</p>
      </div>

      {choose}
      <p role="status" aria-live="polite" className="sr-only">
        {summary}
      </p>

      {rows.length > 0 ? (
        <section aria-label={k.resultsLabel} className="flex flex-col gap-3">
          <VerdictBanner ref={verdictRef} v={v} onMore={() => input.current?.click()} disabled={!hydrated} />
          <ul className="flex flex-col gap-3" aria-label={k.resultsLabel}>
            {rows.map((r) => (
              <ResultRow key={r.id} row={r} stamp={stamp} />
            ))}
          </ul>
        </section>
      ) : (
        <section aria-labelledby={`${uid}-drop`}>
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
            className={cn(
              "flex flex-col items-center gap-4 rounded-panel border-2 border-dashed px-5 py-8 text-center transition-colors duration-150 md:py-10",
              over ? "border-accent-ink bg-accent-wash" : "border-line-strong/60 bg-subtle",
            )}
          >
            <span className="grid size-12 place-items-center rounded-full bg-surface text-accent-ink">
              <FileArrowUp size={24} aria-hidden="true" />
            </span>
            <div className="flex flex-col gap-1">
              <h2 id={`${uid}-drop`}>{touch ? k.drop.titleTouch : k.drop.title}</h2>
              <p className="mx-auto text-small text-ink-secondary">{k.drop.body}</p>
            </div>
            <Button disabled={!hydrated} onClick={() => input.current?.click()} className="w-full sm:w-auto">
              {hydrated ? k.drop.choose : k.drop.loading}
            </Button>
            {/* the lock in the line, before the first word, so it stays with the centred text when it wraps (U6 item 11) */}
            <p data-privacy-line className="text-balance text-center text-small text-ink-secondary">
              <Lock size={20} aria-hidden="true" className="mr-2 inline-block align-[-5px]" />
              {k.drop.privacy}
            </p>
          </div>
        </section>
      )}

      <TimestampPanel pack={pack} stamp={stamp} />

      {/* what was sealed: before any drop (all "Not checked yet") and while some are unchecked; gone once every file matched */}
      {unchecked.length > 0 && (
        <section aria-labelledby={`${uid}-sealed`} className="flex flex-col gap-3">
          <h2 id={`${uid}-sealed`}>{k.sealedFiles}</h2>
          <p className="text-small text-ink-secondary">{fmt(k.sealedNotChecked, { matched: matched.size, total: sealed.length })}</p>
          <ul className="flex flex-col divide-y divide-line rounded-panel border border-line bg-surface">
            {unchecked.map((f) => (
              <li key={f.name} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                <span className="flex flex-col">
                  <span className="mono text-[16px]">{f.name}</span>
                  <span className="text-caption text-ink-secondary">
                    {k.kind[f.kind]} · {formatSize(f.size)}
                  </span>
                </span>
                <StatusBadge status="needs-check" label={k.notCheckedYet} />
              </li>
            ))}
          </ul>
        </section>
      )}

      <Panel className="flex flex-col gap-4">
        <h2>{k.provesTitle}</h2>
        <div className="grid gap-5 md:grid-cols-2">
          <div className="flex flex-col gap-2">
            <p data-testid="proves-heading" className={cn("flex items-center gap-2 font-medium", p.tone === "ok" ? "text-ok" : "text-ink")}>
              {p.tone === "ok" ? (
                <CheckCircle size={20} aria-hidden="true" className="shrink-0" />
              ) : (
                <Info size={20} aria-hidden="true" className="shrink-0 text-ink-secondary" />
              )}
              {p.title}
            </p>
            <p data-testid="proves-body" className="text-small">
              {p.body}
            </p>
          </div>
          <div className="flex flex-col gap-2">
            <p className="flex items-center gap-2 font-medium text-check">
              <XCircle size={20} aria-hidden="true" className="shrink-0" /> {k.notProvesTitle}
            </p>
            <p className="text-small">{k.notProves}</p>
          </div>
        </div>
      </Panel>
    </>
  );
}

const TONE: Record<Exclude<VerdictKind, "none">, { Icon: typeof CheckCircle; cls: string; ink: string; alert?: true }> = {
  unchanged: { Icon: CheckCircle, cls: "border-ok/40 bg-ok-wash", ink: "text-ok" },
  different: { Icon: WarningOctagon, cls: "border-mismatch/40 bg-mismatch-wash", ink: "text-mismatch" },
  unconfirmed: { Icon: WarningOctagon, cls: "border-mismatch/40 bg-mismatch-wash", ink: "text-mismatch", alert: true },
  unreadable: { Icon: Question, cls: "border-check/40 bg-check-wash", ink: "text-check" },
  checking: { Icon: SealCheck, cls: "border-line bg-surface", ink: "text-ink-secondary" },
};

/** The overall verdict at the top of the results, with the collapsed drop zone ("Check more files"). */
function VerdictBanner({ v, onMore, disabled, ref }: { v: Verdict; onMore: () => void; disabled: boolean; ref: React.Ref<HTMLDivElement> }) {
  if (v.kind === "none") return null;
  const { Icon, cls, ink, alert } = TONE[v.kind];
  return (
    <div
      ref={ref}
      data-testid="verdict"
      data-verdict={v.kind}
      role={alert ? "alert" : undefined}
      className={cn("gh-fade flex scroll-mt-24 flex-col gap-4 rounded-panel border-2 p-5 sm:flex-row sm:items-start md:p-6", cls)}
    >
      <div className="flex min-w-0 flex-1 items-start gap-3">
        <Icon size={32} weight="duotone" aria-hidden="true" className={cn("mt-0.5 shrink-0", ink)} />
        <div className="flex min-w-0 flex-col gap-1">
          <h2 className={cn("text-[20px] leading-7 md:text-[22px] md:leading-8", ink)}>{v.headline}</h2>
          {v.others?.map((o) => (
            <p key={o.text} className={cn("flex items-center gap-2 font-medium", o.tone === "ok" ? "text-ok" : "text-ink")}>
              {o.tone === "ok" ? <CheckCircle size={20} aria-hidden="true" className="shrink-0" /> : <Question size={20} aria-hidden="true" className="shrink-0 text-check" />}
              {o.text}
            </p>
          ))}
          {v.detail && <p className="text-small text-ink">{v.detail}</p>}
        </div>
      </div>
      <Button variant="secondary" disabled={disabled} onClick={onMore} className="w-full shrink-0 sm:w-auto">
        <Plus size={20} aria-hidden="true" className="shrink-0" />
        {k.drop.more}
      </Button>
    </div>
  );
}

function TimestampPanel({ pack, stamp }: { pack: PublicPack; stamp: Stamp }) {
  const replaces = pack.manifest.prevPackId !== null;
  return (
    <Panel className="flex flex-col gap-4" role="region" aria-labelledby="stamp-h">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="stamp-h" className="flex items-center gap-2">
          <SealCheck size={24} aria-hidden="true" className="shrink-0 text-accent-ink" /> {k.record}
        </h2>
        <span role="status">
          {stamp.state === "checking" && <StatusBadge status="info" label={k.stamp.checking} />}
          {stamp.state === "ok" && <StatusBadge status="ok" label={k.stamp.ok} />}
          {stamp.state === "failed" && <StatusBadge status="mismatch" label={k.stamp.failed} />}
        </span>
      </div>

      {stamp.state === "failed" ? (
        <div className="flex flex-col gap-1 rounded-control border border-mismatch/30 bg-mismatch-wash p-4">
          <p className="flex items-center gap-2 font-medium text-mismatch">
            <WarningOctagon size={20} aria-hidden="true" className="shrink-0" /> {k.failedTitle}
          </p>
          <p className="text-small text-ink">{k.failedBody}</p>
        </div>
      ) : (
        <dl className="grid gap-x-8 gap-y-3 sm:grid-cols-2">
          <div>
            <dt className="text-caption text-ink-secondary">{k.sealedAt}</dt>
            {/* the sealer's local time first (m12), UTC as the fine print */}
            <dd data-testid="tsa-time" className="font-medium tabular-nums">
              {stamp.state === "ok" ? (
                <>
                  {sealedLocal({ manifest: pack.manifest, tsaTime: stamp.tsaTime }).time}
                  <span className="ml-1.5 text-small font-normal text-ink-secondary">{sealedLocal(pack).zone}</span>
                </>
              ) : (
                <span className="text-ink-secondary">{k.checking}</span>
              )}
            </dd>
            {stamp.state === "ok" && (
              <dd data-testid="tsa-time-utc" className="text-caption tabular-nums text-ink-secondary">
                {fmt(k.utcLine, { time: formatUtc(stamp.tsaTime) })}
              </dd>
            )}
          </div>
          <div>
            <dt className="text-caption text-ink-secondary">{k.authority}</dt>
            <dd className="font-medium">
              {stamp.state === "ok" ? (
                <>
                  <span data-testid="tsa-name">{fmt(k.authorityValue, { name: stamp.authority })}</span>
                  <span data-testid="tsa-cn" className="block text-caption font-normal text-ink-secondary">
                    {stamp.tsa}
                  </span>
                </>
              ) : (
                <span className="text-ink-secondary">{k.checking}</span>
              )}
            </dd>
          </div>
        </dl>
      )}

      <p className="text-small text-ink-secondary">
        {k.explainer} {stamp.state === "ok" ? k.sigOk : stamp.state === "failed" ? k.sigFailed : k.sigChecking}
      </p>
      <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-caption text-ink-secondary">
        <span>{fmt(k.version, { v: pack.version })}</span>
        {replaces && <span>{k.replaces}</span>}
      </p>
    </Panel>
  );
}

function ResultRow({ row, stamp }: { row: Row; stamp: Stamp }) {
  const [open, setOpen] = useState(false);
  const v = row.verdict;
  const sealOk = stamp.state === "ok";
  const panelId = useId();
  const r = k.row;
  return (
    <li
      className={cn(
        "gh-fade flex flex-col gap-3 rounded-panel border p-4",
        (!v || (v.status === "unchanged" && !sealOk)) && "border-line bg-surface",
        v?.status === "unchanged" && sealOk && "border-ok/30 bg-ok-wash",
        v?.status === "different" && "gh-shake border-mismatch/40 bg-mismatch-wash",
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <span className="flex min-w-0 flex-col">
          <span className="font-medium [overflow-wrap:anywhere]">{row.name}</span>
          <span className="text-caption text-ink-secondary">
            {formatSize(row.size)}
            {v?.status === "unchanged" && <> · {fmt(r.matches, { label: v.label })}</>}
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
          {/* a disclosure inside a status card: a neutral text button, never a second semantic colour */}
          <button
            type="button"
            className="-ml-2 inline-flex min-h-12 items-center gap-1.5 self-start rounded-control px-2 text-small font-medium text-ink underline decoration-ink-secondary/50 underline-offset-4 transition-colors duration-150 hover:decoration-ink"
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
                  <p className="text-ink-secondary">{r.none}</p>
                )}
              </>
            )}
          </div>
        </>
      )}
    </li>
  );
}

function Fingerprint({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-caption text-ink-secondary">{label}</span>
      <code className="select-all rounded-control bg-surface px-3 py-2 font-mono text-[14px] leading-5" style={{ wordBreak: "break-all" }}>
        {value}
      </code>
    </div>
  );
}

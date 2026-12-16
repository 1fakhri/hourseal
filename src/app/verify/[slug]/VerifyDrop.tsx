"use client";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { fmt, t } from "@/i18n";
import { Button } from "@/ui/Button";
import { Icon } from "@/ui/Icon";
import { cn } from "@/ui/cn";
import { fmtNodes } from "@/ui/fmtNodes";
import { CaseSeal } from "@/components/seal/CaseSeal";
import type { SealMode } from "@/lib/seal/shape";
import { useHydrated, useTouch } from "@/ui/client";
import { sha256Hex } from "@/lib/evidence/hash";
import { manifestSha256 } from "@/lib/pack/manifest";
import type { PublicPack } from "@/lib/verify/pack";
import { formatSize, formatUtc, judgeFile, type Verdict as FileVerdict } from "@/lib/verify/match";
import { packTitle, sealedLocal } from "@/lib/verify/title";
import type { ManifestFile } from "@/lib/pack/manifest";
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


/**
 * The check: the sealed record, then the drop zone and what each dropped file is. `sample`: the sample case's pack, whose
 * files anyone may download here to watch the seal hold.
 */
export function VerifyDrop({ pack, sample }: { pack: PublicPack; sample?: ReadonlyArray<{ name: string; href: string }> }) {
  const [stamp, setStamp] = useState<Stamp>({ state: "checking" });
  const [rows, setRows] = useState<Row[]>([]);
  const [over, setOver] = useState(false);
  const hydrated = useHydrated();
  const touch = useTouch();
  const nextId = useRef(1);
  const input = useRef<HTMLInputElement>(null);
  const verdictRef = useRef<HTMLDivElement>(null);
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
  // a sealed file a dropped one was compared with (its closest, and different): named in the sealed files' list, so the
  // list and the dropped row ("The closest sealed file is …") agree
  const comparedWith = new Map<string, string[]>();
  for (const r of different) {
    const near = r.verdict?.status === "different" ? r.verdict.closest : null;
    if (near) comparedWith.set(near.name, [...(comparedWith.get(near.name) ?? []), r.name]);
  }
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
  const more = () => input.current?.click();

  // the seal's state: petrol and whole when every file checked matches, broken in red when one differs, ink while
  // nothing is checked yet or when the timestamp did not verify (never petrol then)
  const sealState: SealState =
    stamp.state === "failed" ? "failed" : v.kind === "different" ? "broken" : v.kind === "unchanged" && ok ? "whole" : "waiting";
  // every sealed file matched: the verdict says so in its headline (verify-green.html), the count under it
  const all = v.kind === "unchanged" && matched.size === sealed.length;

  return (
    <>
      <h1 className="app-h1">{k.title}</h1>
      <p className="app-lead">{k.lead}</p>

      <Record pack={pack} stamp={stamp} sealState={sealState} />

      {sample && (
        <p role="note" aria-label={k.sample.label} className="sample-note">
          <span>{k.sample.line}</span>
          <span className="sample-links">
            {sample.map((f) => (
              <a key={f.name} href={f.href} download={f.name}>
                <Icon name="download" size={16} />
                {fmt(k.sample.download, { name: f.name })}
              </a>
            ))}
          </span>
        </p>
      )}

      {choose}
      <p role="status" aria-live="polite" className="sr-only">
        {summary}
      </p>

      {rows.length === 0 ? (
        // the drop zone: the one dashed edge on the page, what to drop on the left, the page's one primary on the right
        <section
          aria-labelledby="drop-h"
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
          className="drop verify-drop"
        >
          <div>
            <h2 id="drop-h">{touch ? k.drop.titleTouch : k.drop.title}</h2>
            <p>
              {k.drop.body} {k.drop.privacy}
            </p>
          </div>
          <Button disabled={!hydrated} onClick={more}>
            <Icon name="upload" />
            {hydrated ? k.drop.choose : k.drop.loading}
          </Button>
        </section>
      ) : (
        <>
          <VerdictBlock ref={verdictRef} v={v} all={all} n={unchanged.length} hash={pack.manifestSha256} />
          <section aria-labelledby="checked-h" className="hs-block">
            <div className="block-head">
              <h2 id="checked-h" className="app-h2">
                {k.resultsLabel}
              </h2>
              <Button variant="text" disabled={!hydrated} onClick={more}>
                <Icon name="plus" size={16} />
                {k.drop.more}
              </Button>
            </div>
            <table className="vfy-table" aria-labelledby="checked-h">
              <tbody>
                {rows.map((r) => (
                  <ResultRow key={r.id} row={r} stamp={stamp} />
                ))}
              </tbody>
            </table>
          </section>
        </>
      )}

      {/* what was sealed: before any drop (all "Not checked yet") and while some are unchecked; gone once every file matched */}
      {unchecked.length > 0 && (
        <section aria-labelledby="sealed-h" className="hs-block">
          <h2 id="sealed-h" className="app-h2">
            {k.sealedFiles}
          </h2>
          <p className="vfy-sub small">{fmt(k.sealedNotChecked, { matched: matched.size, total: sealed.length })}</p>
          <table className="vfy-table" aria-labelledby="sealed-h">
            <tbody>
              {unchecked.map((f) => (
                <tr key={f.name}>
                  <td>
                    <b>{f.name}</b>
                    <span className="src">{fmt(k.kindSize, { kind: k.kind[f.kind], size: formatSize(f.size) })}</span>
                  </td>
                  <td className="r">
                    <span className="status plain">
                      {comparedWith.has(f.name) ? (
                        // one flex item; the file name moves to the next line whole rather than break at its hyphen
                        <span>{fmtNodes(k.comparedWith, { names: <span className="fname">{comparedWith.get(f.name)!.join(k.verdict.and)}</span> })}</span>
                      ) : (
                        k.notCheckedYet
                      )}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {/* what this proves, and what it doesn't: side by side, one under the other on a phone; in ink */}
      <div className="proves hs-block">
        <section aria-labelledby="proves-h">
          <h2 id="proves-h" data-testid="proves-heading" className="app-h2">
            {p.title}
          </h2>
          <p data-testid="proves-body">{p.body}</p>
        </section>
        <section aria-labelledby="not-proves-h">
          <h2 id="not-proves-h" className="app-h2">
            {k.notProvesTitle}
          </h2>
          <p>{k.notProves}</p>
        </section>
      </div>
    </>
  );
}

type SealState = "waiting" | "whole" | "broken" | "failed";

/** How the case seal is pressed per state: ink while waiting or not confirmed, petrol once every file matches (it
 *  holds, never green), red and split when one does not; and the motion that brings it there (direction §7). */
const SEAL_OF: Record<SealState, { mode: SealMode; animate?: "hold" | "split" }> = {
  waiting: { mode: "ink" },
  whole: { mode: "holds", animate: "hold" },
  broken: { mode: "broken", animate: "split" },
  failed: { mode: "ink" },
};

/**
 * The sealed record (verify-*.html): the well with the case seal pressed from the sealed manifest's SHA-256 and its
 * caption on the left, the neutral case title and the timestamp's rows on the right. The seal is decoration: its caption
 * says its state in words. Keyed by state, so the hold (ink to petrol) and the split play once on each change.
 */
function Record({ pack, stamp, sealState }: { pack: PublicPack; stamp: Stamp; sealState: SealState }) {
  const { mode, animate } = SEAL_OF[sealState];
  const replaces = pack.manifest.prevPackId !== null;
  return (
    <section aria-labelledby="record-h" className="verify-hero">
      <figure className="vh-seal">
        <CaseSeal key={sealState} hash={pack.manifestSha256} mode={mode} size={220} animate={animate} />
        <figcaption className="small">{k.seal[sealState]}</figcaption>
      </figure>
      <div className="vh-record">
        <p id="record-h" className="label">
          {k.record}
        </p>
        {/* the neutral case title (no personal data): the kind of payment, the country and when it was sealed. The
            time only once the timestamp verified, and the time it proves (U3): never while checking or after it failed */}
        <h2 data-testid="pack-title" className="vh-title">
          {keepTogether(stamp.state === "ok" ? packTitle({ manifest: pack.manifest, tsaTime: stamp.tsaTime }) : packTitle(pack, false))}
        </h2>
        <dl className="kv">
          {stamp.state !== "failed" && (
            <>
              <div>
                <dt>{k.sealedAt}</dt>
                {stamp.state === "ok" ? (
                  <dd>
                    {/* the sealer's local time first (m12), the same moment in UTC under it */}
                    <span data-testid="tsa-time">
                      {sealedLocal({ manifest: pack.manifest, tsaTime: stamp.tsaTime }).time} {sealedLocal(pack).zone}
                    </span>
                    <span data-testid="tsa-time-utc" className="src">
                      {fmt(k.utcLine, { time: formatUtc(stamp.tsaTime) })}
                    </span>
                  </dd>
                ) : (
                  <dd className="pending">{k.checking}</dd>
                )}
              </div>
              <div>
                <dt>{k.authority}</dt>
                {stamp.state === "ok" ? (
                  <dd>
                    <span data-testid="tsa-name">{fmt(k.authorityValue, { name: stamp.authority })}</span>{" "}
                    {/* the certificate's own name (a raw CN) only on request (taste-8 ruling 15) */}
                    <details className="tsa-cert">
                      <summary>{k.certificate}</summary>
                      <span data-testid="tsa-cn" className="src">
                        {stamp.tsa}
                      </span>
                    </details>
                  </dd>
                ) : (
                  <dd className="pending">{k.checking}</dd>
                )}
              </div>
            </>
          )}
          <div>
            <dt>{k.stampLabel}</dt>
            <dd>
              {/* petrol once confirmed, but ink beside a broken seal (petrol is only ever a seal that holds); red when it did
                  not verify; announced when it settles */}
              <span
                role="status"
                data-testid="stamp"
                className={cn(stamp.state === "ok" && (sealState === "broken" ? "ink" : "ok"), stamp.state === "failed" && "flag", stamp.state === "checking" && "pending")}
              >
                {k.stamp[stamp.state]}
              </span>
              <span className="src">
                {stamp.state === "ok" ? k.sigOk : stamp.state === "failed" ? `${k.sigFailed} ${k.failedBody}` : k.sigChecking}
              </span>
            </dd>
          </div>
        </dl>
        {/* the version closes the explainer's paragraph (taste-8, in-20) */}
        <p className="vh-version small">
          {k.explainer} {fmt(k.version, { v: pack.version })}
          {replaces ? <>. {k.replaces}</> : "."}
        </p>
      </div>
    </section>
  );
}

/** The title with its date ("15 Dec 2026") and its time ("9:19 AM") each on one line, wherever the title breaks. */
function keepTogether(title: string): ReactNode[] {
  return title.split(/(\d{1,2} [A-Z][a-z]{2} \d{4}|\d{1,2}:\d{2} [AP]M)/).map((part, i) =>
    i % 2 ? (
      <span key={i} className="nowrap">
        {part}
      </span>
    ) : (
      part
    ),
  );
}

/** Per verdict: the class that colours it (verify.css) and its mark. Petrol holds, red breaks, ink-2 says nothing. */
const TONE: Record<Exclude<VerdictKind, "none">, { tone: "holds" | "broken" | "plain"; icon: "check" | "alert"; alert?: true }> = {
  unchanged: { tone: "holds", icon: "check" },
  different: { tone: "broken", icon: "alert" },
  unconfirmed: { tone: "broken", icon: "alert", alert: true },
  unreadable: { tone: "plain", icon: "alert" },
  checking: { tone: "plain", icon: "alert" },
};

/**
 * The overall verdict over the files' table (verify-green/red.html): the mark, the headline in the verdict's colour,
 * then its explanation in ink. Every sealed file matched: "Every sealed file matches." with the count under it.
 */
function VerdictBlock({ v, all, n, hash, ref }: { v: Verdict; all: boolean; n: number; hash: string; ref: React.Ref<HTMLDivElement> }) {
  if (v.kind === "none") return null;
  const { tone, icon, alert } = TONE[v.kind];
  const headline = all ? k.verdict.allChecked : v.headline;
  const detail = all ? fmt(k.verdict.allCheckedDetail, { n }) : v.detail;
  return (
    <div ref={ref} data-testid="verdict" data-verdict={v.kind} role={alert ? "alert" : undefined} className={cn("verdict", tone)}>
      {/* a different file: the pack's own seal, small and broken, as it is pressed above (no stock alert icon) */}
      {v.kind === "different" ? (
        <span className="verdict-mark seal">
          <CaseSeal hash={hash} mode="broken" size={40} />
        </span>
      ) : (
        v.kind !== "checking" && (
          <span className="verdict-mark">
            <Icon name={icon} />
          </span>
        )
      )}
      <div>
        <h2>{headline}</h2>
        {detail && <p className="body-l">{detail}</p>}
        {v.others?.map((o) => (
          <p key={o.text} className="body-l">
            {o.text}
          </p>
        ))}
      </div>
    </div>
  );
}

/** Each character of `mine` that differs from `sealed` at the same place, marked .bad (red). */
function Diff({ mine, sealed }: { mine: string; sealed: string }) {
  const out: React.ReactNode[] = [];
  let run = "";
  let bad = false;
  const flush = (key: number) => {
    if (run) out.push(bad ? <span key={key} className="bad">{run}</span> : run);
    run = "";
  };
  [...mine].forEach((c, i) => {
    const b = c !== sealed[i];
    if (b !== bad) flush(i);
    bad = b;
    run += c;
  });
  flush(mine.length);
  return <>{out}</>;
}

function ResultRow({ row, stamp }: { row: Row; stamp: Stamp }) {
  const v = row.verdict;
  const r = k.row;
  const size = formatSize(row.size);
  const closest: ManifestFile | null = v?.status === "different" ? v.closest : null;
  return (
    <tr data-status={v?.status ?? (row.unreadable ? "unreadable" : "checking")}>
      <td>
        <b>{row.name}</b>
        <span className="src">
          {v?.status === "unchanged"
            ? fmt(r.meta, { size, what: fmt(r.matches, { label: v.label }) })
            : v?.status === "different"
              ? closest
                ? fmt(r.closestMeta, { size, name: closest.name })
                : fmt(r.noneMeta, { size })
              : size}
        </span>
        {v?.status === "different" && row.sha256 && (
          <div className="fps">
            <div>
              <p className="label">{r.yours}</p>
              <p className="hash">{closest ? <Diff mine={row.sha256} sealed={closest.sha256} /> : row.sha256}</p>
            </div>
            {closest && (
              <div>
                <p className="label">{fmt(r.sealedHash, { name: closest.name })}</p>
                <p className="hash">{closest.sha256}</p>
              </div>
            )}
          </div>
        )}
      </td>
      <td className="r">
        <RowStatus row={row} stamp={stamp} />
      </td>
    </tr>
  );
}

/** The row's status in words after a dot: petrol when unchanged under a confirmed seal, red when different. */
function RowStatus({ row, stamp }: { row: Row; stamp: Stamp }) {
  const v = row.verdict;
  const r = k.row;
  if (row.unreadable)
    return (
      <span className="status plain">
        <Icon name="alert" size={16} />
        {r.unreadable}
      </span>
    );
  if (!v) return <span className="status plain">{r.checking}</span>;
  if (v.status === "different")
    return (
      <span className="status broken">
        <i />
        {r.different}
      </span>
    );
  if (stamp.state !== "ok")
    return (
      <span className="status">
        <i />
        {stamp.state === "failed" ? r.matchesSealFailed : r.matchesSealChecking}
      </span>
    );
  return (
    <span className="status sealed">
      <i />
      {r.unchanged}
    </span>
  );
}

"use client";
import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import {
  CaretDown,
  CaretUp,
  CheckCircle,
  FileArrowUp,
  Lock,
  SealCheck,
  WarningOctagon,
  XCircle,
} from "@phosphor-icons/react/dist/ssr";
import { Button } from "@/ui/Button";
import { Panel } from "@/ui/Panel";
import { StatusBadge } from "@/ui/StatusBadge";
import { cn } from "@/ui/cn";
import { sha256Hex } from "@/lib/evidence/hash";
import { manifestSha256 } from "@/lib/pack/manifest";
import type { PublicPack } from "@/lib/verify/pack";
import { formatSize, formatUtc, judgeFile, type Verdict } from "@/lib/verify/match";

type Stamp =
  | { state: "checking" }
  | { state: "ok"; tsaTime: string; tsa: string; authority: string }
  | { state: "failed"; why: string };

type Row = {
  id: number;
  name: string;
  size: number;
  sha256?: string;
  verdict?: Verdict;
  /** The file could not be read or hashed: no claim either way. */
  unreadable?: boolean;
};

const noop = () => () => {};
/** false while the server HTML is on screen, true once React has hydrated (the zone is inert until then). */
const useHydrated = () => useSyncExternalStore(noop, () => true, () => false);

const FRIENDLY_AUTHORITY: Record<string, string> = { FreeTSA: "FreeTSA", DigiCert: "DigiCert" };

const KIND_WORD = { chat_export: "Chat export", receipt: "Receipt", screenshot: "Screenshot" } as const;

export function VerifyDrop({ pack }: { pack: PublicPack }) {
  const [stamp, setStamp] = useState<Stamp>({ state: "checking" });
  const [rows, setRows] = useState<Row[]>([]);
  const [over, setOver] = useState(false);
  const hydrated = useHydrated();
  const nextId = useRef(1);
  const input = useRef<HTMLInputElement>(null);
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
        if (r.ok && r.tsaTime) setStamp({
            state: "ok",
            tsaTime: r.tsaTime.toISOString(),
            tsa: r.tsa ?? pack.tsa,
            authority: FRIENDLY_AUTHORITY[r.authority ?? ""] ?? r.authority ?? r.tsa ?? pack.tsa,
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
      setRows((r) => [...r, ...fresh]);
      await Promise.all(
        files.map(async (f, i) => {
          let patch: Partial<Row>;
          try {
            const sha256 = await sha256Hex(f);
            patch = { sha256, verdict: judgeFile({ sha256, size: f.size, type: f.type }, sealed) };
          } catch {
            patch = { unreadable: true };
          }
          setRows((r) => r.map((x) => (x.id === fresh[i].id ? { ...x, ...patch } : x)));
        }),
      );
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

  const summary = !done.length
    ? ""
    : `${done.length} ${done.length === 1 ? "file" : "files"} checked: ${unchanged.length} ${ok ? "unchanged" : "matching"}, ${different.length} different${unreadable.length ? `, ${unreadable.length} unreadable` : ""}.`;

  return (
    <>
      <div className="flex flex-col gap-3">
        <h1>Check sealed evidence</h1>
        <p className="text-ink-secondary">
          Someone sealed a set of files so that anyone can later prove they haven&apos;t been changed. Drop the original
          files below to compare them with what was sealed.
        </p>
      </div>

      <TimestampPanel pack={pack} stamp={stamp} />

      <section aria-labelledby={`${uid}-drop`} className="flex flex-col gap-4">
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
            "flex flex-col items-center gap-4 rounded-panel border-2 border-dashed px-5 py-10 text-center transition-colors duration-150",
            over ? "border-accent-ink bg-accent-wash" : "border-line bg-subtle",
          )}
        >
          <span className="grid size-12 place-items-center rounded-full bg-surface text-accent-ink">
            <FileArrowUp size={24} aria-hidden="true" />
          </span>
          <div className="flex flex-col gap-1">
            <h2 id={`${uid}-drop`}>Drop the original files to check them</h2>
            <p className="mx-auto text-small text-ink-secondary">Photos, screenshots or the chat export, as you received them.</p>
          </div>
          <input
            ref={input}
            type="file"
            multiple
            aria-label="Choose files to check"
            className="sr-only"
            tabIndex={-1}
            disabled={!hydrated}
            onChange={(e) => {
              if (e.target.files) void check(e.target.files);
              e.target.value = "";
            }}
          />
          <Button disabled={!hydrated} onClick={() => input.current?.click()}>
            {hydrated ? "Choose files" : "Loading…"}
          </Button>
          <p className="flex items-center gap-2 text-small text-ink-secondary">
            <Lock size={20} aria-hidden="true" className="shrink-0" />
            <span>Your files stay on this device; we only compare fingerprints.</span>
          </p>
        </div>

        <p role="status" aria-live="polite" className="sr-only">
          {summary}
        </p>

        {rows.length > 0 && stamp.state === "failed" && (
          <div role="alert" className="flex items-start gap-2 rounded-panel bg-mismatch-wash p-4 text-small text-mismatch">
            <WarningOctagon size={20} aria-hidden="true" className="mt-0.5 shrink-0" />
            <span>
              The seal on this record could not be confirmed, so these results prove nothing. Ask whoever sent you the link
              for a fresh one.
            </span>
          </div>
        )}

        {rows.length > 0 && (
          <ul className="flex flex-col gap-3" aria-label="Files you checked">
            {rows.map((r) => (
              <ResultRow key={r.id} row={r} stamp={stamp} />
            ))}
          </ul>
        )}

        {rows.length > 0 && done.length === rows.length && different.length > 0 && (
          <p className="text-small text-ink-secondary">
            A file marked different is not the one that was sealed: it may be an edited copy, a re-saved image or another
            file entirely.
          </p>
        )}
      </section>

      <section aria-labelledby={`${uid}-sealed`} className="flex flex-col gap-3">
        <h2 id={`${uid}-sealed`}>Sealed files</h2>
        {unchecked.length === 0 ? (
          <div>
            {ok ? (
              <StatusBadge status="ok" label="Every sealed file has been checked" />
            ) : (
              <StatusBadge status="needs-check" label="Every sealed file matched a fingerprint, but the seal is not confirmed" />
            )}
          </div>
        ) : (
          <>
            <p className="text-small text-ink-secondary">
              {matched.size} of {sealed.length} sealed files checked. Names are neutral labels; the originals&apos; names
              are not stored.
            </p>
            <ul className="flex flex-col divide-y divide-line rounded-panel border border-line bg-surface">
              {unchecked.map((f) => (
                <li key={f.name} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                  <span className="flex flex-col">
                    <span className="mono text-[16px]">{f.name}</span>
                    <span className="text-caption text-ink-muted">
                      {KIND_WORD[f.kind]} · {formatSize(f.size)}
                    </span>
                  </span>
                  <StatusBadge status="needs-check" label="Not checked yet" />
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      <Panel className="flex flex-col gap-4">
        <h2>What this proves, and what it doesn&apos;t</h2>
        <div className="grid gap-5 md:grid-cols-2">
          <div className="flex flex-col gap-2">
            <p
              data-testid="proves-heading"
              className={cn("flex items-center gap-2 font-medium", stamp.state === "ok" ? "text-ok" : "text-ink-muted")}
            >
              {stamp.state === "ok" ? (
                <CheckCircle size={20} aria-hidden="true" />
              ) : (
                <WarningOctagon size={20} aria-hidden="true" />
              )}{" "}
              It proves
            </p>
            {stamp.state === "ok" ? (
              <p className="text-small">
                The files you dropped are, byte for byte, the files sealed at{" "}
                <span className="whitespace-nowrap font-medium">{formatUtc(stamp.tsaTime)}</span> by {stamp.authority}, an
                independent timestamp authority.
              </p>
            ) : (
              <p className="text-small">
                {stamp.state === "checking"
                  ? "Waiting for the timestamp check to finish."
                  : "Not confirmed — the timestamp could not be verified."}
              </p>
            )}
          </div>
          <div className="flex flex-col gap-2">
            <p className="flex items-center gap-2 font-medium text-check">
              <XCircle size={20} aria-hidden="true" /> It doesn&apos;t prove
            </p>
            <p className="text-small">
              That the conversation itself is genuine, who wrote it, or that the payment happened. It only shows the
              files haven&apos;t changed since they were sealed.
            </p>
          </div>
        </div>
      </Panel>
    </>
  );
}

function TimestampPanel({ pack, stamp }: { pack: PublicPack; stamp: Stamp }) {
  const replaces = pack.manifest.prevPackId !== null;
  return (
    <Panel className="flex flex-col gap-4" role="region" aria-labelledby="stamp-h">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="stamp-h" className="flex items-center gap-2">
          <SealCheck size={24} aria-hidden="true" className="text-accent-ink" /> Sealed record
        </h2>
        <span role="status">
          {stamp.state === "checking" && <StatusBadge status="info" label="Checking the timestamp" />}
          {stamp.state === "ok" && <StatusBadge status="ok" label="Timestamp confirmed" />}
          {stamp.state === "failed" && <StatusBadge status="mismatch" label="Timestamp not confirmed" />}
        </span>
      </div>

      {stamp.state === "failed" ? (
        <div className="flex flex-col gap-2 rounded-control bg-mismatch-wash p-4 text-mismatch">
          <p className="flex items-center gap-2 font-medium">
            <WarningOctagon size={20} aria-hidden="true" /> We couldn&apos;t confirm the timestamp on this record
          </p>
          <p className="text-small">
            Don&apos;t rely on this page. Ask whoever sent you the link for a fresh one. Reason: {stamp.why}
          </p>
        </div>
      ) : (
        <dl className="grid gap-x-8 gap-y-3 sm:grid-cols-2">
          <div>
            <dt className="text-caption text-ink-muted">Sealed at</dt>
            <dd data-testid="tsa-time" className="font-medium">
              {stamp.state === "ok" ? formatUtc(stamp.tsaTime) : <span className="text-ink-muted">Checking…</span>}
            </dd>
          </div>
          <div>
            <dt className="text-caption text-ink-muted">Timestamp authority</dt>
            <dd className="font-medium">
              {stamp.state === "ok" ? (
                <>
                  <span data-testid="tsa-name">{stamp.authority} — an independent timestamp authority</span>
                  <span data-testid="tsa-cn" className="block text-caption font-normal text-ink-muted">
                    {stamp.tsa}
                  </span>
                </>
              ) : (
                <span className="text-ink-muted">Checking…</span>
              )}
            </dd>
          </div>
        </dl>
      )}

      <p className="text-small text-ink-secondary">
        A timestamp authority is an independent service that signs the exact time it received a fingerprint.{" "}
        {stamp.state === "ok"
          ? "The signature was checked in your browser."
          : stamp.state === "failed"
            ? "We checked the signature in your browser and it did not verify."
            : "Checking the signature in your browser…"}
      </p>
      <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-caption text-ink-muted">
        <span>Version {pack.version}</span>
        {replaces && <span>This replaces an earlier sealed version</span>}
      </p>
    </Panel>
  );
}

function ResultRow({ row, stamp }: { row: Row; stamp: Stamp }) {
  const [open, setOpen] = useState(false);
  const v = row.verdict;
  const sealOk = stamp.state === "ok";
  const panelId = useId();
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
          <span className="break-all font-medium">{row.name}</span>
          <span className="text-caption text-ink-secondary">
            {formatSize(row.size)}
            {v?.status === "unchanged" && <> · matches {v.label}</>}
          </span>
        </span>
        {!v && !row.unreadable && <StatusBadge status="info" label="Checking" />}
        {row.unreadable && <StatusBadge status="needs-check" label="Couldn't read this file — try again" />}
        {v?.status === "unchanged" && sealOk && <StatusBadge status="ok" label="Unchanged since sealing" />}
        {v?.status === "unchanged" && !sealOk && (
          <StatusBadge
            status="needs-check"
            label={
              stamp.state === "failed"
                ? "Matches the listed fingerprint — but the seal itself is not confirmed"
                : "Matches the listed fingerprint — still checking the seal"
            }
          />
        )}
        {v?.status === "different" && <StatusBadge status="mismatch" label="Different from the sealed file" />}
      </div>

      {v?.status === "different" && (
        <>
          <Button
            variant="ghost"
            className="self-start"
            aria-expanded={open}
            aria-controls={panelId}
            onClick={() => setOpen((o) => !o)}
          >
            {open ? "Hide fingerprints" : "Show fingerprints"}
            {open ? <CaretUp size={20} aria-hidden="true" /> : <CaretDown size={20} aria-hidden="true" />}
          </Button>
          <div id={panelId} hidden={!open} className="flex flex-col gap-3 text-small">
            {open && (
              <>
                <Fingerprint label="Fingerprint of your file" value={row.sha256 ?? "could not be read"} />
                {v.closest ? (
                  <Fingerprint label={`Closest sealed file: ${v.closest.name} (${v.why})`} value={v.closest.sha256} />
                ) : (
                  <p className="text-ink-secondary">No file with this fingerprint was sealed.</p>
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
      <code className="select-all rounded-control bg-surface px-3 py-2 text-[14px] leading-5" style={{ wordBreak: "break-all" }}>
        {value}
      </code>
    </div>
  );
}

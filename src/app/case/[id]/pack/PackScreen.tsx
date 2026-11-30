"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowClockwise, ArrowSquareOut, CheckCircle, DownloadSimple, FileText, Plus, SealCheck, XCircle } from "@phosphor-icons/react/dist/ssr";
import { fmt, t } from "@/i18n";
import { caseMetaOf, currentPack, shortVerifyUrl, verifyUrlOf, type CaseData, type PackRecord } from "@/lib/case/data";
import { formatWhen, humanSize } from "@/lib/case/format";
import { buildManifest, ManifestError, type Manifest } from "@/lib/pack/manifest";
import { indiaPlaybook } from "@/lib/playbooks/in";
import { indonesiaPlaybook } from "@/lib/playbooks/id";
import { renderPlaybook } from "@/lib/playbooks/render";
import { AI_TEXT } from "@/lib/review/buildFields";
import { saveJson, type LocalCase } from "@/lib/store/db";
import { OfflineError, postApi } from "@/lib/supabase/api";
import { formatUtc } from "@/lib/verify/match";
import { CaseFrame, type CaseUpdate } from "@/components/case/CaseFrame";
import { CopyButton } from "@/components/case/FormSteps";
import { SealProgress } from "@/components/case/SealProgress";
import { DataError, Notice, Skeleton, StepEmpty, StepHeader, useCaseData } from "@/components/case/step";
import { Button } from "@/ui/Button";
import { ButtonLink } from "@/ui/ButtonLink";
import { Panel } from "@/ui/Panel";

const k = t.pack;
const FRIENDLY: Record<string, string> = { FreeTSA: "FreeTSA", DigiCert: "DigiCert" };

export function PackScreen({ id }: { id: string }) {
  return <CaseFrame id={id}>{(c, update) => <Pack c={c} update={update} />}</CaseFrame>;
}

function Pack({ c, update }: { c: LocalCase; update: CaseUpdate }) {
  const d = useCaseData(c.id);
  return (
    <>
      <StepHeader c={c} title={k.title} lead={k.lead} />
      {d.state === "loading" && <Skeleton label={k.loading} blocks={["h-72", "h-40"]} />}
      {d.state === "error" && <DataError onRetry={d.retry} />}
      {d.state === "ready" && <Loaded key={d.version} c={c} update={update} initial={d.data} />}
    </>
  );
}

class SealFail extends Error {}
/** One seal per case at a time, even when React mounts the screen twice. */
const inFlight = new Map<string, Promise<PackRecord>>();

async function sealCase(c: LocalCase, data: CaseData, onStep: (n: number) => void): Promise<PackRecord> {
  const fields = data.fields ?? [];
  const last = data.packs.at(-1);
  onStep(0);
  const build = async (version: number, prevPackId: string | null, fieldsSalt?: string) => {
    try {
      return await buildManifest({
        caseId: c.id,
        version,
        prevPackId,
        files: data.files,
        fields,
        playbookId: c.country,
        sealedAtClient: new Date().toISOString(),
        ...(fieldsSalt ? { fieldsSalt } : {}),
      });
    } catch (e) {
      throw new SealFail(e instanceof ManifestError && /changed/.test(e.message) ? k.errors.changed : k.errors.generic);
    }
  };
  let built = await build((last?.version ?? 0) + 1, last?.packId ?? null);
  onStep(1);
  const send = async (m: { manifest: Manifest; sha256: string }) => {
    try {
      return await postApi("/api/seal", { caseId: c.id, manifest: m.manifest, sha256: m.sha256 });
    } catch (e) {
      throw new SealFail(e instanceof OfflineError ? k.errors.offline : k.errors.generic);
    }
  };
  let res = await send(built);
  if (res.status === 409) {
    // another version was sealed meanwhile: rebuild on the server's next version, once
    const body = (await res.json().catch(() => ({}))) as { version?: number; prevPackId?: string | null };
    if (typeof body.version === "number") {
      built = await build(body.version, body.prevPackId ?? null, built.fieldsSalt);
      res = await send(built);
    }
  }
  if (!res.ok) {
    const msg = { 401: k.errors.session, 403: k.errors.forbidden, 429: k.errors.slow, 503: k.errors.tsa }[res.status] ?? k.errors.generic;
    throw new SealFail(msg);
  }
  const s = (await res.json()) as { slug: string; tsa: string; tsaTime: string; tsr: string; version: number; packId: string };
  const meta = caseMetaOf(c, data.extraction, data.map, data.chat);
  const record: PackRecord = {
    version: s.version,
    packId: s.packId,
    slug: s.slug,
    tsa: s.tsa,
    tsaTime: s.tsaTime,
    tsr: s.tsr,
    sha256: built.sha256,
    manifest: built.manifest,
    fieldsSalt: built.fieldsSalt,
    fileIds: data.files.map((f) => f.id),
    fields,
    rendered: renderPlaybook(c.country === "in" ? indiaPlaybook : indonesiaPlaybook, fields, meta),
    sealedAt: new Date().toISOString(),
  };
  await saveJson(c.id, "packs", [...data.packs, record]);
  onStep(2);
  return record;
}

function Loaded({ c, update, initial }: { c: LocalCase; update: CaseUpdate; initial: CaseData }) {
  const [data, setData] = useState(initial);
  const [step, setStep] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const caseRef = useRef(c);
  useEffect(() => {
    caseRef.current = c;
  }, [c]);
  const pack = currentPack(data);
  // the story and the chronology go in the sealed answers only once the user has read them (report step)
  const storyUnread = !!data.fields?.some((f) => AI_TEXT.has(f.key) && !f.confirmed);
  const canSeal = (c.status === "report" || c.status === "sealed") && !!data.fields && !pack && !storyUnread;

  const run = useCallback(async () => {
    setError(null);
    let p = inFlight.get(c.id);
    if (!p) {
      p = sealCase(caseRef.current, data, setStep);
      inFlight.set(c.id, p);
      p.finally(() => inFlight.delete(c.id)).catch(() => {});
    } else setStep(1);
    try {
      const record = await p;
      setData((d) => ({ ...d, packs: d.packs.some((x) => x.packId === record.packId) ? d.packs : [...d.packs, record] }));
      setStep(3);
      await update({ ...caseRef.current, status: "sealed" }).catch(() => {});
    } catch (e) {
      setError(e instanceof SealFail ? e.message : k.errors.generic);
    }
  }, [c.id, data, update]);

  // arriving from the report: seal straight away (once)
  const started = useRef(false);
  useEffect(() => {
    if (canSeal && !started.current) {
      started.current = true;
      void run();
    }
  }, [canSeal, run]);

  if (!data.fields || (c.status !== "report" && c.status !== "sealed" && !data.packs.length)) {
    return <StepEmpty icon={<FileText size={24} aria-hidden="true" />} title={k.empty.title} body={k.empty.body} href={`/case/${c.id}/report`} cta={k.empty.cta} />;
  }

  if (!pack && storyUnread) {
    return <StepEmpty icon={<FileText size={24} aria-hidden="true" />} title={k.storyFirst.title} body={k.storyFirst.body} href={`/case/${c.id}/report#story`} cta={k.storyFirst.cta} />;
  }

  if (pack && step === null) return <Certificate c={c} data={data} pack={pack} />;
  if (pack && step !== null && step >= 3) return <Certificate c={c} data={data} pack={pack} justSealed />;

  const last = data.packs.at(-1);
  if (!canSeal && last) {
    // files changed since the last seal, and the new details are not through review yet
    return (
      <>
        <Notice
          tone="check"
          action={
            <ButtonLink href={`/case/${c.id}/${c.status === "evidence" ? "evidence" : "review"}`} variant="secondary" className="shrink-0">
              {fmt(k.resealCta, { next: last.version + 1 })}
            </ButtonLink>
          }
        >
          {fmt(k.reseal, { v: last.version, next: last.version + 1 })}
        </Notice>
        <Certificate c={c} data={data} pack={last} />
      </>
    );
  }

  return (
    <Panel className="flex flex-col gap-5">
      <h2 className="flex items-center gap-2">
        <SealCheck size={24} aria-hidden="true" className="text-accent-ink" />
        {k.sealing}
      </h2>
      <SealProgress step={step ?? 0} failed={!!error} />
      {error && (
        <Notice
          tone="mismatch"
          alert
          action={
            <Button variant="secondary" className="shrink-0" onClick={() => void run()}>
              <ArrowClockwise size={20} aria-hidden="true" />
              {k.retry}
            </Button>
          }
        >
          {error}
        </Notice>
      )}
    </Panel>
  );
}

function Certificate({ c, data, pack, justSealed = false }: { c: LocalCase; data: CaseData; pack: PackRecord; justSealed?: boolean }) {
  const [authority, setAuthority] = useState<string | null>(null);
  const [pdf, setPdf] = useState<{ state: "idle" | "building" | "error" } | { state: "ready"; url: string }>({ state: "idle" });
  const heading = useRef<HTMLHeadingElement>(null);
  const url = verifyUrlOf(pack.slug);
  const files = pack.fileIds.map((id) => data.files.find((f) => f.id === id)).filter((f) => !!f);
  const earlier = data.packs.filter((p) => p.version < pack.version).reverse();

  useEffect(() => {
    if (justSealed) heading.current?.focus();
  }, [justSealed]);
  useEffect(() => {
    let live = true;
    import("@/lib/tsa/verify")
      .then(({ verifyTimestamp }) => verifyTimestamp(pack.tsr, pack.sha256))
      .then((v) => live && setAuthority(v.ok ? (FRIENDLY[v.authority ?? ""] ?? v.authority ?? pack.tsa) : pack.tsa))
      .catch(() => live && setAuthority(pack.tsa));
    return () => {
      live = false;
    };
  }, [pack]);
  useEffect(() => () => {
    if (pdf.state === "ready") URL.revokeObjectURL(pdf.url);
  }, [pdf]);

  async function download() {
    if (pdf.state === "ready") return save(pdf.url);
    setPdf({ state: "building" });
    try {
      const { buildPdf } = await import("@/lib/pack/pdf");
      const blob = await buildPdf({
        caseMeta: caseMetaOf(c, data.extraction, data.map, data.chat),
        rendered: pack.rendered,
        files,
        manifest: pack.manifest,
        seal: { slug: pack.slug, tsa: pack.tsa, tsaTime: pack.tsaTime, version: pack.version, verifyUrl: url, tsr: pack.tsr },
        fields: pack.fields,
        fieldsSalt: pack.fieldsSalt,
      });
      const u = URL.createObjectURL(blob);
      setPdf({ state: "ready", url: u });
      save(u);
    } catch {
      setPdf({ state: "error" });
    }
  }
  function save(u: string) {
    const a = document.createElement("a");
    a.href = u;
    a.download = `goldenhour-evidence-pack-v${pack.version}.pdf`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  return (
    <>
      <section aria-labelledby="cert-title" className="relative flex flex-col overflow-hidden rounded-panel border border-line bg-surface">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line bg-accent-wash px-5 py-4 md:px-6">
          <h2 id="cert-title" ref={heading} tabIndex={-1} className="flex items-center gap-2 outline-none">
            <SealCheck size={28} weight="regular" aria-hidden="true" className="text-accent-ink" />
            {k.sealed}
          </h2>
          <span className="flex flex-wrap items-center gap-2 text-small">
            <span className="rounded-full bg-surface px-3 py-1 font-medium text-ink">{fmt(k.version, { v: pack.version })}</span>
            {pack.manifest.prevPackId && <span className="text-ink-secondary">{fmt(k.replaces, { v: pack.version - 1 })}</span>}
          </span>
        </div>
        <dl className="grid gap-x-8 gap-y-5 px-5 py-5 md:grid-cols-2 md:px-6">
          <div className="flex flex-col gap-1">
            <dt className="text-caption font-medium text-ink-secondary">{k.sealedAt}</dt>
            <dd data-testid="pack-tsa-time" className="mono text-[17px] font-semibold text-ink">
              {formatUtc(pack.tsaTime)}
            </dd>
            <dd className="text-small text-ink-secondary">{fmt(k.localTime, { time: formatWhen(pack.tsaTime, c.tz) })}</dd>
          </div>
          <div className="flex flex-col gap-1">
            <dt className="text-caption font-medium text-ink-secondary">{k.authority}</dt>
            <dd className="font-medium text-ink">{authority ? fmt(k.authorityValue, { name: authority }) : <span className="gh-skeleton inline-block h-5 w-40 rounded-full" />}</dd>
            <dd className="text-caption text-ink-secondary">{pack.tsa}</dd>
          </div>
          <div className="flex flex-col gap-2 md:col-span-2">
            <dt className="text-caption font-medium text-ink-secondary">{k.fingerprint}</dt>
            <dd className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <span className="font-mono text-[15px] leading-6 text-ink [overflow-wrap:anywhere] select-all">{pack.sha256}</span>
              <CopyButton value={pack.sha256} label={k.copyFingerprint} />
            </dd>
          </div>
        </dl>
        <div className="flex flex-col gap-3 border-t border-line px-5 py-5 md:px-6">
          <h3 className="text-small font-semibold text-ink">{fmt(k.files, { n: files.length })}</h3>
          <ul className="flex flex-col gap-2">
            {files.map((f) => {
              const m = pack.manifest.files.find((x) => x.sha256 === f.sha256 && x.kind === f.kind);
              return (
                <li key={f.id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 text-small">
                  <span className="min-w-0 break-all text-ink">{f.name}</span>
                  <span className="text-caption text-ink-secondary">
                    {m ? fmt(k.fileLabel, { label: m.name }) : ""} · {humanSize(f.size)} · <span className="mono">{f.sha256.slice(0, 8)}…</span>
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
        <div className="flex flex-col gap-3 border-t border-line px-5 py-5 md:px-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
            <Button size="lg" onClick={download} loading={pdf.state === "building"} className="w-full sm:w-auto">
              <DownloadSimple size={20} aria-hidden="true" />
              {pdf.state === "building" ? k.building : k.download}
            </Button>
            <a
              href={url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-14 items-center justify-center gap-2 rounded-control border border-line bg-surface px-5 text-[17px] font-medium text-ink transition-colors duration-150 hover:bg-subtle active:scale-[0.98]"
            >
              {k.openVerify}
              <ArrowSquareOut size={20} aria-hidden="true" />
              <span className="sr-only">({t.step.external})</span>
            </a>
          </div>
          {pdf.state === "error" && (
            <p role="alert" className="text-small font-medium text-mismatch">
              {k.errors.pdf}
            </p>
          )}
          <div className="flex flex-col gap-2 rounded-control border border-line bg-subtle/60 p-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="flex min-w-0 flex-col text-small">
              <span className="text-ink-secondary">{k.linkLabel}</span>
              <span data-testid="pack-verify-link" title={url} className="font-mono text-ink [overflow-wrap:anywhere]">
                {shortVerifyUrl(url)}
              </span>
            </p>
            <CopyButton value={url} label={k.copyLink} copiedText={k.linkCopied} className="justify-center">
              {k.copyLink}
            </CopyButton>
          </div>
        </div>
      </section>

      <p role="status" className="sr-only">
        {justSealed ? `${k.sealed}. ${formatUtc(pack.tsaTime)}` : ""}
      </p>

      <Panel className="grid gap-5 md:grid-cols-2">
        <div className="flex flex-col gap-2">
          <h3 className="flex items-center gap-2 text-[17px] font-semibold text-ok">
            <CheckCircle size={20} aria-hidden="true" />
            {k.proves}
          </h3>
          <p className="text-small text-ink">{k.provesBody}</p>
        </div>
        <div className="flex flex-col gap-2">
          <h3 className="flex items-center gap-2 text-[17px] font-semibold text-check">
            <XCircle size={20} aria-hidden="true" />
            {k.notProves}
          </h3>
          <p className="text-small text-ink">{k.notProvesBody}</p>
        </div>
      </Panel>

      <p className="text-ink-secondary">{k.next[c.country]}</p>

      <div className="flex flex-col gap-2">
        <ButtonLink href={`/case/${c.id}/evidence`} variant="ghost" className="self-start px-3">
          <Plus size={20} aria-hidden="true" />
          {k.addMore}
        </ButtonLink>
        <p className="text-small text-ink-secondary">{fmt(k.addMoreNote, { v: pack.version + 1 })}</p>
      </div>

      {earlier.length > 0 && (
        <section aria-labelledby="earlier-title" className="flex flex-col gap-2">
          <h2 id="earlier-title" className="text-[17px] leading-[26px]">
            {k.earlier}
          </h2>
          <ul className="flex flex-col divide-y divide-line rounded-panel border border-line bg-surface text-small">
            {earlier.map((p) => (
              <li key={p.packId} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                <span className="text-ink">{fmt(k.earlierRow, { v: p.version, time: formatUtc(p.tsaTime) })}</span>
                <a href={verifyUrlOf(p.slug)} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-12 items-center gap-1.5 font-medium text-accent-ink">
                  {k.openVerify}
                  <ArrowSquareOut size={16} aria-hidden="true" />
                  <span className="sr-only">({t.step.external})</span>
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

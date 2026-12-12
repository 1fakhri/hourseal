"use client";
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { ArrowClockwise, ArrowSquareOut, DownloadSimple, FileArchive, FileText, Phone, Plus, ShareNetwork } from "@phosphor-icons/react/dist/ssr";
import { fmt, t } from "@/i18n";
import { caseMetaOf, currentPack, fieldsChangedSince, verifyUrlOf, type CaseData, type PackRecord } from "@/lib/case/data";
import { iascAllFiled } from "@/lib/case/due";
import { formatSealed, formatWhen, humanSize } from "@/lib/case/format";
import { buildManifest, ManifestError, type Manifest } from "@/lib/pack/manifest";
import { buildSealedZip, SealedFilesError, sealedOriginals, sealedZipName } from "@/lib/pack/sealedFiles";
import { indiaPlaybook } from "@/lib/playbooks/in";
import { indonesiaPlaybook } from "@/lib/playbooks/id";
import { fillSeal, renderPlaybook } from "@/lib/playbooks/render";
import type { RenderedField, RenderedPlaybook } from "@/lib/playbooks/types";
import { saveJson, type LocalCase } from "@/lib/store/db";
import { OfflineError, postApi } from "@/lib/supabase/api";
import { formatUtc } from "@/lib/verify/match";
import { CaseFrame, type CaseUpdate } from "@/components/case/CaseFrame";
import { EvidenceRail, tsaShort } from "@/components/case/EvidenceRail";
import { CallScript } from "@/components/case/CallCard";
import { DueList } from "@/components/case/DueRow";
import { isIdentifier, titleParts } from "@/components/case/FormSteps";
import { useGoldenHour } from "@/components/case/GoldenHourClock";
import { SealProgress } from "@/components/case/SealProgress";
import { useHydrated } from "@/components/case/hooks";
import { Breakable } from "@/components/case/Breakable";
import { DataError, Notice, Skeleton, StepEmpty, StepHeader, useCaseData } from "@/components/case/step";
import { LetterText } from "@/components/artefacts/LetterText";
import { Rosette } from "@/components/seal/Rosette";
import { fmtNodes } from "@/components/review/Beats";
import { Button } from "@/ui/Button";
import { ButtonAnchor, ButtonLink } from "@/ui/ButtonLink";
import { CopyButton } from "@/ui/CopyButton";
import { cn } from "@/ui/cn";
import { packChanges } from "@/lib/pack/changes";

const k = t.pack;

export function PackScreen({ id }: { id: string }) {
  // the full grid: the Sealed page lays the documents out beside their actions (handoff "Sealed")
  return (
    <CaseFrame id={id} wide>
      {(c, update) => <Pack c={c} update={update} />}
    </CaseFrame>
  );
}

/** A step of the flow that is not the sealed page itself: the task column, with the step's own header. */
function Column({ c, children }: { c: LocalCase; children: ReactNode }) {
  return (
    <div className="flex max-w-[640px] flex-col gap-8">
      <StepHeader c={c} at="pack" title={k.title} lead={k.lead} />
      {children}
    </div>
  );
}

function Pack({ c, update }: { c: LocalCase; update: CaseUpdate }) {
  const d = useCaseData(c.id);
  if (d.state === "ready") return <Loaded key={d.version} c={c} update={update} initial={d.data} />;
  return (
    <Column c={c}>
      <EvidenceRail c={c} data={undefined} />
      {d.state === "loading" && <Skeleton label={k.loading} blocks={["h-72", "h-40"]} />}
      {d.state === "error" && <DataError onRetry={d.retry} />}
    </Column>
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
  // "Seal version N" from the report: the details changed after the current seal, so seal them as the next version
  const [askedNext] = useState(() => typeof window !== "undefined" && new URLSearchParams(window.location.search).get("next") === "1");
  const outdated = !!pack && askedNext && fieldsChangedSince(pack, data.fields);
  const canSeal = (c.status === "report" || c.status === "sealed") && !!data.fields && (!pack || outdated);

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
    return (
      <Column c={c}>
        <EvidenceRail c={c} data={data} />
        <StepEmpty icon={<FileText size={24} aria-hidden="true" />} title={k.empty.title} body={k.empty.body} href={`/case/${c.id}/report`} cta={k.empty.cta} />
      </Column>
    );
  }

  if (pack && step === null && !outdated) return <Certificate c={c} data={data} pack={pack} update={update} />;
  if (pack && step !== null && step >= 3) return <Certificate c={c} data={data} pack={pack} update={update} justSealed />;

  const last = data.packs.at(-1);
  if (!canSeal && last) {
    // files changed since the last seal, and the new details are not through review yet
    return (
      <>
        <Notice
          tone="check"
          className="mb-8 max-w-[760px]"
          action={
            <ButtonLink href={`/case/${c.id}/${c.status === "evidence" ? "evidence" : "review"}`} variant="secondary" className="shrink-0">
              {fmt(k.resealCta, { next: last.version + 1 })}
            </ButtonLink>
          }
        >
          {fmt(k.reseal, { v: last.version, next: last.version + 1 })}
        </Notice>
        <Certificate c={c} data={data} pack={last} update={update} />
      </>
    );
  }

  return (
    <Column c={c}>
    <EvidenceRail c={c} data={data} />
    {/* the sealing as quiet steps on rules: information, no box and no icon */}
    <section aria-labelledby="sealing-title" className="flex flex-col gap-5">
      <h2 id="sealing-title">{k.sealing}</h2>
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
    </section>
    </Column>
  );
}

/** A sheet in the stack: its tab, its preview on paper, its foot, and what its Copy copies. */
type Doc = { id: string; tab: string; body: ReactNode; foot: string; copy: string; copyLabel: string; what: string };

/** The answers worth copying from a form: every value the form asks for (no instructions, nothing missing). */
const answered = (fs: RenderedField[]) => fs.filter((f) => f.kind !== "do" && !f.missing && !f.sameAs && f.value.trim());
const fieldsOf = (r: RenderedPlaybook["forms"][number]) => answered(r.steps.flatMap((s) => s.fields));
/** "Label: value" lines, a form's title over its answers when there are several forms. */
const answersText = (forms: RenderedPlaybook["forms"]) =>
  forms
    .map((f) => [...(forms.length > 1 ? [f.title] : []), ...fieldsOf(f).map((x) => `${x.label}: ${x.value}`)].join("\n"))
    .join("\n\n");

/** The first answers of a form as label/value rows on the sheet; the rest are in the PDF. */
type Section = { title: string; fields: RenderedField[] };
/** The first SHOWN answered fields, under their form step's own name ("Data Korban (Victim)"): two "Nama Bank" rows
 *  mean nothing without saying whose bank each is. */
function previewOf(forms: RenderedPlaybook["forms"]): Section[] {
  const out: Section[] = [];
  let left = SHOWN;
  for (const st of forms.flatMap((f) => f.steps)) {
    const fields = answered(st.fields).slice(0, left);
    if (!fields.length) continue;
    out.push({ title: st.title.replace(/^Step \d+:\s*/, ""), fields });
    left -= fields.length;
    if (!left) break;
  }
  return out;
}

function FormPreview({ sections }: { sections: Section[] }) {
  return (
    <div className="sheet-body">
      {sections.map((sec, n) => (
        <div key={sec.title + n} className="form-sec">
          <p className="sheet-h">{titleParts(sec.title).main}</p>
          {titleParts(sec.title).aside && <p className="sheet-h-sub">{titleParts(sec.title).aside}</p>}
          <dl>
            {sec.fields.map((f, i) => {
              const id = isIdentifier(f.value) && f.value.length <= 80;
              return (
                <div key={f.label + i} className="form-r">
                  <dt>{f.label}</dt>
                  <dd>{id ? <span className="id">{f.value}</span> : f.value}</dd>
                </div>
              );
            })}
          </dl>
        </div>
      ))}
    </div>
  );
}

const SHOWN = 5;
function formFoot(total: number) {
  const more = Math.max(0, total - SHOWN);
  return more === 0 ? k.docs.formAll : more === 1 ? k.docs.formFootOne : fmt(k.docs.formFoot, { n: more });
}

/**
 * The documents as sealed, in the order the person needs them: India the call script on top, then the police form and
 * the bank letter; Indonesia the IASC answers on top, then the police chronology (in Indonesian, as it goes in).
 */
function docsOf(rendered: RenderedPlaybook, seal: { verifyUrl: string; tsaTime: string; tsa: string }, tz: string): Doc[] {
  const docs: Doc[] = [];
  const letter = (l: RenderedPlaybook["letters"][number], tab: string, label: string, what: string, foot: string) => {
    const text = fillSeal(l.text, seal, tz);
    docs.push({
      id: l.id,
      tab,
      body: <LetterText className="sheet-body" text={text} lang={l.lang} blankHint={t.report.letter.blankHint} paragraphs={6} />,
      foot,
      copy: text,
      copyLabel: label,
      what,
    });
  };
  if (rendered.callCard) {
    docs.push({
      id: "script",
      tab: k.docs.script,
      body: <CallScript card={rendered.callCard} />,
      foot: t.report.call.sheetFoot,
      copy: rendered.callCard.lines.map((l) => l.text).join("\n"),
      copyLabel: k.docs.copyScript,
      what: k.docs.whatScript,
    });
  }
  const forms = rendered.forms.filter((f) => fieldsOf(f).length);
  if (forms.length) {
    const india = rendered.id === "in";
    const shown = india ? [forms[0]] : forms;
    const all = shown.flatMap(fieldsOf);
    docs.push({
      id: "form",
      tab: india ? k.docs.policeForm : k.docs.iasc,
      body: <FormPreview sections={previewOf(shown)} />,
      foot: formFoot(all.length),
      copy: answersText(shown),
      copyLabel: k.docs.copyAnswers,
      what: india ? k.docs.whatForm : k.docs.whatIasc,
    });
  }
  const bank = rendered.letters.find((l) => l.id === "bank-letter");
  if (bank) letter(bank, k.docs.letter, k.docs.copyLetter, k.docs.whatLetter, k.docs.letterFoot);
  const chron = rendered.letters.find((l) => l.id === "kronologi");
  if (chron) letter(chron, k.docs.chronology, k.docs.copyChronology, k.docs.whatChronology, k.docs.chronologyFoot);
  return docs;
}

/**
 * The document tabs: a segmented control attached to the top of the paper (taste-6 ruling 3), the WAI-ARIA tabs
 * pattern (roving tabindex, arrows, Home, End). Only the selected sheet is shown.
 */
function DocTabs({ docs, at, onPick }: { docs: Doc[]; at: number; onPick: (i: number) => void }) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  function key(e: KeyboardEvent, i: number) {
    const n = docs.length;
    const j = e.key === "ArrowRight" ? (i + 1) % n : e.key === "ArrowLeft" ? (i + n - 1) % n : e.key === "Home" ? 0 : e.key === "End" ? n - 1 : -1;
    if (j < 0) return;
    e.preventDefault();
    onPick(j);
    refs.current[j]?.focus();
  }
  return (
    <div role="tablist" aria-label={k.docs.tabs} className="doc-tabs">
      {docs.map((d, i) => (
        <button
          key={d.id}
          ref={(el) => {
            refs.current[i] = el;
          }}
          type="button"
          role="tab"
          id={`tab-${d.id}`}
          aria-controls={`doc-${d.id}`}
          aria-selected={i === at}
          tabIndex={i === at ? 0 : -1}
          onClick={() => onPick(i)}
          onKeyDown={(e) => key(e, i)}
        >
          {d.tab}
        </button>
      ))}
    </div>
  );
}

/** The fingerprint as 4 lines of 2 groups of 8, read out whole. */
function Hash({ value }: { value: string }) {
  const groups = value.match(/.{1,8}/g) ?? [value];
  const lines: string[] = [];
  for (let i = 0; i < groups.length; i += 2) lines.push(groups.slice(i, i + 2).join(" "));
  return (
    <code className="hash select-all">
      {lines.map((l) => (
        <span key={l} aria-hidden="true">
          {l}
        </span>
      ))}
      <span className="sr-only">{value}</span>
    </code>
  );
}

/** "Call 1930 now", or IASC within the hour, until it is done; then "Your evidence is sealed" and the PDF. */
function useHeadline(c: LocalCase, forms: number) {
  const { now, g } = useGoldenHour(c);
  if (c.country === "in") return c.calledAt ? ("done" as const) : ("call" as const);
  if (iascAllFiled(c.iascFiled ?? [], forms)) return "done" as const;
  return now > 0 && g.phase === "after" ? ("iascAfter" as const) : ("iasc" as const);
}

export function Certificate({ c, data, pack, update, justSealed = false }: { c: LocalCase; data: CaseData; pack: PackRecord; update?: CaseUpdate; justSealed?: boolean }) {
  const [authority, setAuthority] = useState<string | null>(null);
  const [pdf, setPdf] = useState<{ state: "idle" | "building" | "error" } | { state: "ready"; url: string }>({ state: "idle" });
  const [tab, setTab] = useState(0);
  const [calling, setCalling] = useState(false);
  const [callError, setCallError] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const hydrated = useHydrated();
  const canShare = hydrated && typeof navigator.share === "function";
  const url = verifyUrlOf(pack.slug);
  const files = pack.fileIds.map((id) => data.files.find((f) => f.id === id)).filter((f) => !!f);
  const earlier = data.packs.filter((p) => p.version < pack.version).reverse();
  const prev = data.packs.find((p) => p.version === pack.version - 1);
  const changes = prev ? packChanges(prev, pack) : null;
  const addedList = changes ? [...(changes.report ? [k.addsReport] : []), ...changes.files] : [];
  const added = addedList.length ? fmt(k.adds, { v: pack.version, list: addedList.join(", ") }) : null;
  // the originals as sealed, when this device still holds every one of them (a demo case, or the phone that sealed it)
  const originals = sealedOriginals(pack, data.files);
  const [zip, setZip] = useState<"idle" | "building" | "error" | "changed">("idle");
  const rendered = pack.rendered;
  const docs = useMemo(() => docsOf(rendered, { verifyUrl: url, tsaTime: pack.tsaTime, tsa: pack.tsa }, c.tz), [rendered, url, pack.tsaTime, pack.tsa, c.tz]);
  const doc = docs[Math.min(tab, docs.length - 1)];
  // what's due now: the deadlines as of today (a 1930 call logged after sealing starts its 24 hours)
  const dues = useMemo(() => {
    if (!data.fields) return rendered.deadlines ?? [];
    try {
      return renderPlaybook(c.country === "in" ? indiaPlaybook : indonesiaPlaybook, pack.fields, caseMetaOf(c, data.extraction, data.map, data.chat)).deadlines;
    } catch {
      return rendered.deadlines ?? [];
    }
  }, [c, data, pack.fields, rendered.deadlines]);
  const headline = useHeadline(c, rendered.forms?.length ?? 0);
  const sealedLine = fmt(k.sealedLine, { time: formatSealed(pack.tsaTime, c.tz) });

  useEffect(() => {
    if (justSealed) heading.current?.focus();
  }, [justSealed]);
  useEffect(() => {
    let live = true;
    import("@/lib/tsa/verify")
      .then(({ verifyTimestamp }) => verifyTimestamp(pack.tsr, pack.sha256))
      .then((v) => live && setAuthority(v.ok ? (v.authority ?? pack.tsa) : pack.tsa))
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
  function save(u: string, name = `hourseal-evidence-pack-v${pack.version}.pdf`) {
    const a = document.createElement("a");
    a.href = u;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }
  async function downloadFiles() {
    if (!originals) return;
    setZip("building");
    try {
      const u = URL.createObjectURL(await buildSealedZip(originals, pack.manifest));
      save(u, sealedZipName(pack.version));
      setTimeout(() => URL.revokeObjectURL(u), 60_000);
      setZip("idle");
    } catch (e) {
      // a stored file that no longer hashes to its seal can't be fixed by trying again
      setZip(e instanceof SealedFilesError ? "changed" : "error");
    }
  }
  async function markCalled() {
    if (!update) return;
    setCalling(true);
    setCallError(false);
    try {
      await update({ ...c, calledAt: new Date().toISOString() });
    } catch {
      // the call was made either way: say the note didn't save, as the report's call card does (R3 review, M4)
      setCallError(true);
    } finally {
      setCalling(false);
    }
  }

  const done = headline === "done";
  const downloadButton = (primary: boolean) => (
    <Button variant={primary ? "primary" : "secondary"} onClick={download} loading={pdf.state === "building"} className="w-full sm:w-auto">
      <DownloadSimple size={20} aria-hidden="true" />
      {pdf.state === "building" ? k.building : k.download}
    </Button>
  );
  const external = <span className="sr-only">({t.step.external})</span>;

  return (
    // one element: CaseLayout's gap would otherwise stack on each part's own margin (R3 review, I3 and M1)
    <div className="sealed">
      {/* from 1080 the seal is the rail's hero, beside the headline; under 1080 it sits beside the H1 (taste-9 ruling 3) */}
      <EvidenceRail c={c} data={data} pack={pack} seal="hero" justSealed={justSealed} />
      <div className="sealed-top">
        {/* the seal leads (taste-8 ruling 5): "Your evidence is sealed" and its proof line, then the first thing to do */}
        <section aria-labelledby="cert-title" data-testid="certificate" className="sealed-call">
          {/* under 1080 the seal sits beside the headline at 96 px, above the fold (taste-9 ruling 3); from 1080 it is
              the rail's hero */}
          <div className="sealed-head">
            <h1 id="cert-title" ref={heading} tabIndex={-1} className="outline-none">
              {k.done}
            </h1>
            <span role="img" aria-label={k.sealLabel} className="sealed-seal">
              <Rosette hash={pack.sha256} variant="stamp" size={96} animate={justSealed} />
            </span>
          </div>
          {/* one line of proof directly under the headline (taste-6 ruling 4): local time first, then the verify page */}
          <div className="sealed-proof">
            <p>{sealedLine}</p>
            <a href={url} target="_blank" rel="noopener noreferrer" className="link inline-flex min-h-12 items-center gap-1.5">
              {k.openVerify}
              <ArrowSquareOut size={18} aria-hidden="true" className="shrink-0" />
              {external}
            </a>
          </div>
          {pack.version > 1 && (
            <p className="text-small text-ink-2">
              {fmt(k.version, { v: pack.version })}. {pack.manifest.prevPackId && fmt(k.replaces, { v: pack.version - 1 })}
              {added && (
                <>
                  {" "}
                  <span data-testid="pack-adds" className="text-ink">
                    {added}
                  </span>
                </>
              )}
            </p>
          )}
        </section>
        <section aria-labelledby="sealed-next-title" className="sealed-next">
          <h2 id="sealed-next-title">
            {headline === "call" ? k.call.title : headline === "iasc" ? t.caseHome.iasc.title : headline === "iascAfter" ? t.caseHome.iasc.titleAfter : k.nextTitle}
          </h2>
          <p className="lead text-ink-2">{headline === "call" ? k.call.lead : headline === "done" ? k.next[c.country] : k.iasc.lead}</p>
          <div className="sealed-act">
            {headline === "call" ? (
              <>
                <ButtonAnchor href="tel:1930" className="w-full sm:w-auto">
                  <Phone size={20} aria-hidden="true" />
                  {k.call.cta}
                </ButtonAnchor>
                {update && (
                  <Button variant="ghost" disabled={calling} onClick={markCalled} className="self-start sm:self-auto">
                    {t.report.call.calledCta}
                  </Button>
                )}
              </>
            ) : headline === "done" ? (
              <span className="flex flex-col">{downloadButton(true)}</span>
            ) : (
              <ButtonAnchor href="https://iasc.ojk.go.id" target="_blank" rel="noopener noreferrer" className="w-full sm:w-auto">
                {t.caseHome.iasc.cta}
                <ArrowSquareOut size={20} aria-hidden="true" />
                {external}
              </ButtonAnchor>
            )}
          </div>
          {headline === "call" && callError && (
            <p role="alert" className="mt-2 text-small font-medium text-red">
              {t.step.saveError}
            </p>
          )}
        </section>
      </div>

      {doc && (
        <section aria-label={k.docs.label} className="docs">
          <div className="docs-main">
            <DocTabs docs={docs} at={docs.indexOf(doc)} onPick={setTab} />
            <div className="stack">
              {docs.map((d) => (
                <div key={d.id} id={`doc-${d.id}`} role="tabpanel" aria-labelledby={`tab-${d.id}`} hidden={d !== doc} tabIndex={0} className="paper sheet">
                  {d.body}
                  <div className="sfoot">
                    <p>{d.foot}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
          <div className="side">
            <div className="side-act">
              {!done && downloadButton(false)}
              <CopyButton text={doc.copy} label={doc.copyLabel} what={doc.what} />
            </div>
            {pdf.state === "error" && (
              <p role="alert" className="mt-2 text-small font-medium text-red">
                {k.errors.pdf}
              </p>
            )}
            {dues.length > 0 && (
              <div className="dues">
                {/* an h2 in the outline (the page has no other heading above it), set at the side column's h3 size */}
                <h2 className="text-[19px] leading-6 [font-stretch:92%]">{k.dues}</h2>
                <DueList deadlines={dues} tz={c.tz} className="mt-2" />
              </div>
            )}
          </div>
        </section>
      )}
      {!doc && (
        <div className="mt-8 flex flex-col items-start gap-2">
          {!done && downloadButton(false)}
          {pdf.state === "error" && (
            <p role="alert" className="text-small font-medium text-red">
              {k.errors.pdf}
            </p>
          )}
        </div>
      )}

      <section aria-labelledby="ev-title" className="ev-s">
        <h2 id="ev-title">{k.evidence}</h2>
        <p data-testid="pack-local-time" className="when">
          {sealedLine}
        </p>
        {/* the authority by its plain name ("DigiCert"); its certificate's own name only on request (taste-8 ruling 15) */}
        <p className="tsa">
          {fmtNodes(k.tsaLine, {
            name: tsaShort(authority ?? pack.tsa),
            time: (
              <span data-testid="pack-tsa-time" className="num">
                {formatUtc(pack.tsaTime)}
              </span>
            ),
          })}
        </p>
        <details className="tsa-cert text-small text-ink-2">
          <summary>{t.verify.certificate}</summary>
          <span className="block [overflow-wrap:anywhere]">{pack.tsa}</span>
        </details>
        <p className="sub">{k.sub}</p>
        <div className="pg">
          <div>
            <p className="lbl">{k.fingerprint}</p>
            <Hash value={pack.sha256} />
            <CopyButton text={pack.sha256} label={k.copyFingerprint} what={k.whatFingerprint} />
          </div>
          <div>
            <p className="lbl">{k.files}</p>
            {/* the neutral names the record keeps, with their true sizes (never a chat's title or a file's own name) */}
            <ul className="files" data-testid="pack-files">
              {pack.manifest.files.map((m) => (
                <li key={m.sha256 + m.name}>
                  <span className="min-w-0 [overflow-wrap:anywhere]">{m.name}</span>
                  <span>{humanSize(m.size)}</span>
                </li>
              ))}
            </ul>
            <p className="mt-2 text-small text-ink-2">{k.neutralNames}</p>
            {originals ? (
              <Button variant="ghost" onClick={downloadFiles} loading={zip === "building"} className="mt-1">
                <FileArchive size={20} aria-hidden="true" />
                {zip === "building" ? k.buildingFiles : k.downloadFiles}
              </Button>
            ) : (
              <p className="mt-2 text-small text-ink-2">{k.filesGone}</p>
            )}
            {(zip === "error" || zip === "changed") && (
              <p role="alert" className="mt-1 text-small font-medium text-red">
                {zip === "changed" ? k.errors.filesChanged : k.errors.files}
              </p>
            )}
          </div>
          <div>
            <p className="lbl">{k.linkLabel}</p>
            <p className="url">
              {/* the whole link, as it will be pasted, breaking after a / . - or _ (U4 item 10, U6 item 5) */}
              <a href={url} target="_blank" rel="noopener noreferrer" data-testid="pack-verify-link" className="mono wrap-any link">
                <Breakable value={url} />
              </a>
            </p>
            <div className="flex flex-wrap items-center gap-x-6">
              <CopyButton text={url} label={k.copyLink} what={k.whatLink} />
              {canShare ? (
                <button type="button" className="copy" onClick={() => navigator.share({ title: k.shareTitle, text: k.shareText, url }).catch(() => {})}>
                  <ShareNetwork aria-hidden="true" />
                  <span className="copy-label">{k.share}</span>
                </button>
              ) : (
                <a href={`https://wa.me/?text=${encodeURIComponent(`${k.shareText} ${url}`)}`} target="_blank" rel="noopener noreferrer" className="copy">
                  <ShareNetwork aria-hidden="true" />
                  <span className="copy-label">{k.shareWhatsApp}</span>
                  {external}
                </a>
              )}
            </div>
          </div>
        </div>

        <div className="ev-more">
          <div>
            <h3>{k.proves}</h3>
            <p className="mt-1">{k.provesBody}</p>
          </div>
          <div>
            <h3>{k.notProves}</h3>
            <p className="mt-1">{k.notProvesBody}</p>
          </div>
          <div>
            <ButtonLink href={`/case/${c.id}/evidence`} variant="ghost">
              <Plus size={20} aria-hidden="true" />
              {k.addMore}
            </ButtonLink>
            <p className="text-small text-ink-2">{fmt(k.addMoreNote, { v: pack.version + 1 })}</p>
          </div>
        </div>

        {earlier.length > 0 && (
          <section aria-labelledby="earlier-title" className="mt-10 flex max-w-[760px] flex-col gap-2">
            <h3 id="earlier-title">{k.earlier}</h3>
            <ul className="flex flex-col divide-y divide-line border-y border-line">
              {earlier.map((p) => (
                <li key={p.packId} className="flex flex-wrap items-center justify-between gap-x-4 py-2">
                  {/* local time first, UTC after it (UI gate 2, m10) */}
                  <span className="flex flex-col">
                    <span className="text-ink">{fmt(k.earlierRow, { v: p.version, time: formatWhen(p.tsaTime, c.tz) })}</span>
                    <span className="text-small text-ink-2">{formatUtc(p.tsaTime)}</span>
                  </span>
                  <a href={verifyUrlOf(p.slug)} target="_blank" rel="noopener noreferrer" className="link inline-flex min-h-12 items-center gap-1.5">
                    {k.openVerify}
                    <ArrowSquareOut size={16} aria-hidden="true" />
                    {external}
                  </a>
                </li>
              ))}
            </ul>
          </section>
        )}
      </section>

      <p role="status" className={cn("sr-only")}>
        {justSealed ? `${k.done}. ${sealedLine}` : ""}
      </p>
    </div>
  );
}

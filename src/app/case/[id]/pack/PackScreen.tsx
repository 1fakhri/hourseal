"use client";
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { fmt, t } from "@/i18n";
import { caseMetaOf, currentPack, fieldsChangedSince, verifyUrlOf, type CaseData, type PackRecord } from "@/lib/case/data";
import { iascAllFiled } from "@/lib/case/due";
import { formatClock, formatSealed, formatWhen, humanSize, zoneAbbr } from "@/lib/case/format";
import { buildManifest, ManifestError, type Manifest } from "@/lib/pack/manifest";
import { buildSealedZip, SealedFilesError, sealedOriginals, sealedZipName } from "@/lib/pack/sealedFiles";
import { indiaPlaybook } from "@/lib/playbooks/in";
import { indonesiaPlaybook } from "@/lib/playbooks/id";
import { fillSeal, renderPlaybook } from "@/lib/playbooks/render";
import type { RenderedField, RenderedPlaybook } from "@/lib/playbooks/types";
import { getCase, saveJson, type LocalCase } from "@/lib/store/db";
import { OfflineError, postApi } from "@/lib/supabase/api";
import { formatUtc } from "@/lib/verify/match";
import { CaseFrame, type CaseUpdate, useCaseId } from "@/components/case/CaseFrame";
import { CasePane } from "@/components/case/CaseChrome";
import { CallScript } from "@/components/case/CallCard";
import { DueList } from "@/components/case/DueRow";
import { isIdentifier, titleParts } from "@/components/case/FormSteps";
import { useGoldenHour } from "@/components/case/GoldenHourDial";
import { SealProgress } from "@/components/case/SealProgress";
import { Breakable } from "@/components/case/Breakable";
import { BackToCase, DataError, Notice, SampleCall, Skeleton, StepEmpty, StepHeader, useCaseData } from "@/components/case/step";
import { LetterText } from "@/components/artefacts/LetterText";
import { Paper, PaperFoot } from "@/components/artefacts/Paper";
import { CaseSeal } from "@/components/seal/CaseSeal";
import { Button } from "@/ui/Button";
import { ButtonAnchor, ButtonLink } from "@/ui/ButtonLink";
import { CopyButton } from "@/ui/CopyButton";
import { Icon } from "@/ui/Icon";
import { usePaneShown, useReducedMotion } from "@/ui/client";
import { packChanges } from "@/lib/pack/changes";

const k = t.pack;

/** The timestamp authority in one word ("DigiCert", "FreeTSA"). */
export function tsaShort(tsa: string): string {
  if (/digicert/i.test(tsa)) return "DigiCert";
  if (/freetsa/i.test(tsa)) return "FreeTSA";
  return tsa.split(/[\s,]/)[0] || tsa;
}

/** This step's page (page.tsx): the case from the URL, on the client (useCaseId). */
export function PackRoute() {
  return <PackScreen id={useCaseId()} />;
}

export function PackScreen({ id }: { id: string }) {
  // the case file's column stays: "Your seal" sits in it from 1181 px (sealed.html); sealing takes it over (seal.css)
  return <CaseFrame id={id}>{(c, update) => <Pack c={c} update={update} />}</CaseFrame>;
}

/** A step of the flow that is not the sealed page itself: the task column, with the step's own header. */
function Column({ c, children }: { c: LocalCase; children: ReactNode }) {
  return (
    <div className="flex max-w-[640px] flex-col gap-8">
      <StepHeader title={k.title} lead={k.lead} back={c} />
      {children}
    </div>
  );
}

function Pack({ c, update }: { c: LocalCase; update: CaseUpdate }) {
  const d = useCaseData(c.id);
  if (d.state === "ready") return <Loaded key={d.version} c={c} update={update} publish={d.set} initial={d.data} />;
  return (
    <Column c={c}>
      {d.state === "loading" && <Skeleton label={k.loading} blocks={["h-72", "h-40"]} />}
      {d.state === "error" && <DataError onRetry={d.retry} />}
    </Column>
  );
}

class SealFail extends Error {}
/** One seal per case at a time, even when React mounts the screen twice. */
const inFlight = new Map<string, Promise<PackRecord>>();

/** `onStep`: the step reached (0 hashing, 1 the timestamp authority, 2 sealed), with the fingerprint once it is made. */
async function sealCase(c: LocalCase, data: CaseData, onStep: (n: number, sha256?: string) => void): Promise<PackRecord> {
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
  onStep(1, built.sha256);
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
      onStep(1, built.sha256);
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
  onStep(2, built.sha256);
  return record;
}


/** The sealing flow, then the sealed page (exported for its tests). `publish`: the shared case data's `set` (the case
 *  shell's copy, useCaseData), which gets the new pack as soon as it is made. */
export function Loaded({
  c,
  update,
  publish,
  initial,
}: {
  c: LocalCase;
  update: CaseUpdate;
  publish?: (f: (d: CaseData) => CaseData) => void;
  initial: CaseData;
}) {
  const [data, setData] = useState(initial);
  const [step, setStep] = useState<number | null>(null);
  const [hash, setHash] = useState<string | undefined>();
  const [error, setError] = useState<string | null>(null);
  const reduce = useReducedMotion();
  const caseRef = useRef(c);
  useEffect(() => {
    caseRef.current = c;
  }, [c]);
  const pack = currentPack(data);
  // "Seal version N" from the report: the details changed after the current seal, so seal them as the next version
  const [askedNext] = useState(() => typeof window !== "undefined" && new URLSearchParams(window.location.search).get("next") === "1");
  const outdated = !!pack && askedNext && fieldsChangedSince(pack, data.fields);
  const canSeal = (c.status === "report" || c.status === "sealed") && !!data.fields && (!pack || outdated);

  // the sealing page says when its seal is whole (every mark, the pressed edge, a moment held): only then the sealed page.
  // `whole`: it said so for this run; `waiting`: the run waits for it. A screen that goes (hidden by the router, or
  // unmounted) lets the wait go, so no run is left waiting on a press whose timers stopped.
  const whole = useRef(false);
  const waiting = useRef<(() => void) | null>(null);
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
      waiting.current?.();
    };
  }, []);
  const onPressed = useCallback(() => {
    whole.current = true;
    waiting.current?.();
  }, []);
  const pressedWhole = useCallback(
    () =>
      whole.current || !live.current
        ? Promise.resolve()
        : new Promise<void>((r) => {
            waiting.current = () => {
              waiting.current = null;
              r();
            };
          }),
    [],
  );
  const onStep = useCallback((n: number, sha?: string) => {
    setStep(n);
    if (sha) setHash(sha);
  }, []);
  const run = useCallback(async () => {
    setError(null);
    whole.current = false;
    let p = inFlight.get(c.id);
    if (!p) {
      p = sealCase(caseRef.current, data, onStep);
      inFlight.set(c.id, p);
      p.finally(() => inFlight.delete(c.id)).catch(() => {});
    } else setStep(1);
    try {
      const record = await p;
      // the truth first: the case is sealed now (its pack is on the device), for the case home, the rail, My cases and
      // the report, whether or not this page is still there to finish the press (V3 final fix F1)
      setStep(2);
      publish?.((d) => (d.packs.some((x) => x.packId === record.packId) ? d : { ...d, packs: [...d.packs, record] }));
      // from the case as stored now: the user may have saved something on another screen meanwhile ("I've called 1930")
      const now = (await getCase(c.id).catch(() => undefined)) ?? caseRef.current;
      if (now.status !== "sealed") await update({ ...now, status: "sealed" }).catch(() => {});
      // then the seal finishes pressing on the sealing page, however fast the timestamp came, and the sealed page takes over
      if (!reduce) await pressedWhole();
      setData((d) => ({ ...d, packs: d.packs.some((x) => x.packId === record.packId) ? d.packs : [...d.packs, record] }));
      setStep(3);
    } catch (e) {
      setError(e instanceof SealFail ? e.message : k.errors.generic);
    }
  }, [c.id, data, update, publish, onStep, pressedWhole, reduce]);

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
        <StepEmpty icon={<Icon name="doc" />} title={k.empty.title} body={k.empty.body} href={`/case/${c.id}/report`} cta={k.empty.cta} />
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
          className="max-w-[760px]"
          action={
            <ButtonLink href={`/case/${c.id}/${c.status === "evidence" ? "evidence" : "review"}`} variant="line" className="shrink-0">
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
    <>
      <BackToCase c={c} />
      <SealProgress step={step ?? 0} failed={!!error} hash={hash} files={data.files.length} onPressed={onPressed}>
        {error && (
          <Notice
            tone="mismatch"
            alert
            className="sealing-error"
            action={
              <Button variant="line" className="shrink-0" onClick={() => void run()}>
                {k.retry}
              </Button>
            }
          >
            {error}
          </Notice>
        )}
      </SealProgress>
    </>
  );
}

/** A sheet in the stack: its tab, its running head (as the report's sheets), its preview on paper, its foot, and what its Copy copies. */
type Doc = { id: string; tab: string; head: string; body: ReactNode; foot: string; copy: string; copyLabel: string; what: string };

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
 * The documents as sealed (sealed.html "Your documents, filled in"): the bank letter on top, then India's call script
 * and police form, or Indonesia's IASC answers and the police chronology (in Indonesian, as it goes in).
 */
function docsOf(rendered: RenderedPlaybook, seal: { verifyUrl: string; tsaTime: string; tsa: string }, tz: string): Doc[] {
  const letter = (l: RenderedPlaybook["letters"][number] | undefined, tab: string, label: string, what: string, foot: string): Doc | null => {
    if (!l) return null;
    const text = fillSeal(l.text, seal, tz);
    return {
      id: l.id,
      tab,
      head: titleParts(l.title).main,
      body: <LetterText className="sheet-body" text={text} lang={l.lang} blankHint={t.report.letter.blankHint} paragraphs={6} />,
      foot,
      copy: text,
      copyLabel: label,
      what,
    };
  };
  const card = rendered.callCard;
  const script: Doc | null = card
    ? {
        id: "script",
        tab: k.docs.script,
        head: t.report.call.sheet,
        // the running head says "Say this to the 1930 operator": the script without its own heading
        body: (
          <div className="sheet-body">
            <CallScript card={card} head={false} />
          </div>
        ),
        foot: t.report.call.sheetFoot,
        copy: card.lines.map((l) => l.text).join("\n"),
        copyLabel: k.docs.copyScript,
        what: k.docs.whatScript,
      }
    : null;
  const forms = rendered.forms.filter((f) => fieldsOf(f).length);
  const india = rendered.id === "in";
  const shown = india ? forms.slice(0, 1) : forms;
  const form: Doc | null = shown.length
    ? {
        id: "form",
        tab: india ? k.docs.policeForm : k.docs.iasc,
        head: titleParts(shown[0].title).main,
        body: <FormPreview sections={previewOf(shown)} />,
        foot: formFoot(shown.flatMap(fieldsOf).length),
        copy: answersText(shown),
        copyLabel: k.docs.copyAnswers,
        what: india ? k.docs.whatForm : k.docs.whatIasc,
      }
    : null;
  const bank = letter(rendered.letters.find((l) => l.id === "bank-letter"), k.docs.letter, k.docs.copyLetter, k.docs.whatLetter, k.docs.letterFoot);
  const chron = letter(rendered.letters.find((l) => l.id === "kronologi"), k.docs.chronology, k.docs.copyChronology, k.docs.whatChronology, k.docs.chronologyFoot);
  return [bank, script, form, chron].filter((d): d is Doc => !!d);
}

/** The document tabs (sealed.html `.doc-tabs`): the WAI-ARIA tabs pattern (roving tabindex, arrows, Home, End). */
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

/** "Call 1930 now", or IASC within the hour, until it is done; then "Your evidence is sealed" and the PDF. */
function useHeadline(c: LocalCase, forms: number) {
  const { now, g } = useGoldenHour(c);
  if (c.country === "in") return c.calledAt ? ("done" as const) : ("call" as const);
  if (iascAllFiled(c.iascFiled ?? [], forms)) return "done" as const;
  return now > 0 && g.phase === "after" ? ("iascAfter" as const) : ("iasc" as const);
}

/**
 * "Your seal" (sealed.html's case file): the 200 px seal pressed from the fingerprint in petrol (it holds), what its marks
 * are, the fingerprint, the timestamp in the case's time and in UTC, and the verify link with Copy and WhatsApp. In the
 * case file's pane from 1181 px (an `aside`); below that a region in the page, under the call row, never folded away.
 */
function SealPanel({ c, pack, authority, url, justSealed, pane }: { c: LocalCase; pack: PackRecord; authority: string | null; url: string; justSealed: boolean; pane: boolean }) {
  const Tag = pane ? "aside" : "section";
  const external = <span className="sr-only">({t.step.external})</span>;
  return (
    <Tag className="casefile seal-panel" data-testid="seal-aside" data-in={pane ? "pane" : "page"} aria-label={k.yourSeal}>
      <h2>
        {k.yourSeal} <span>{fmt(k.version, { v: pack.version })}</span>
      </h2>
      <div className="seal-fig">
        <CaseSeal hash={pack.sha256} mode="holds" size={200} animate={justSealed ? "hold" : undefined} />
      </div>
      <p className="small seal-cap">{k.eachMark}</p>
      <dl className="kv">
        <div>
          <dt>{k.fingerprint}</dt>
          <dd className="hash">{pack.sha256}</dd>
        </div>
        <div>
          <dt>{k.timestamp}</dt>
          <dd>
            <span className="block">{fmt(k.signedBy, { name: tsaShort(authority ?? pack.tsa), time: `${formatClock(pack.tsaTime, c.tz)} ${zoneAbbr(pack.tsaTime, c.tz)}` })}</span>
            <span data-testid="pack-tsa-time" className="src">
              {formatUtc(pack.tsaTime)}
            </span>
            {/* the authority's certificate name only on request (taste-8 ruling 15) */}
            <details className="tsa-cert">
              <summary className="small">{t.verify.certificate}</summary>
              <span className="src [overflow-wrap:anywhere]">{pack.tsa}</span>
            </details>
          </dd>
        </div>
        <div>
          <dt>{k.linkLabel}</dt>
          <dd className="url">
            {/* the whole link, as it will be pasted, breaking after a / . - or _ (U4 item 10, U6 item 5) */}
            <a href={url} target="_blank" rel="noopener noreferrer" data-testid="pack-verify-link" className="mono wrap-any">
              <Breakable value={url} />
            </a>
          </dd>
        </div>
      </dl>
      <div className="seal-acts">
        <CopyButton text={url} label={k.copyLink} what={k.whatLink} className="btn btn-quiet btn-sm" />
        <a href={`https://wa.me/?text=${encodeURIComponent(`${k.shareText} ${url}`)}`} target="_blank" rel="noopener noreferrer" className="btn btn-quiet btn-sm">
          {k.shareWhatsApp}
          {external}
        </a>
      </div>
    </Tag>
  );
}

export function Certificate({ c, data, pack, update, justSealed = false }: { c: LocalCase; data: CaseData; pack: PackRecord; update?: CaseUpdate; justSealed?: boolean }) {
  const [authority, setAuthority] = useState<string | null>(null);
  const [pdf, setPdf] = useState<{ state: "idle" | "building" | "error" } | { state: "ready"; url: string }>({ state: "idle" });
  const [tab, setTab] = useState(0);
  const [calling, setCalling] = useState(false);
  const [callError, setCallError] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const pane = usePaneShown();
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
  const h1 = headline === "call" ? k.headCall : headline === "done" ? k.done : k.headIasc;
  // India's `done` is a call the case recorded ("I've called 1930"): said first, then the next step
  const doneLead = c.country === "in" ? `${k.calledDone} ${k.next.in}` : k.next[c.country];
  const lead = headline === "call" ? k.call.lead : headline === "done" ? doneLead : k.iasc.lead;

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

  const external = <span className="sr-only">({t.step.external})</span>;
  const downloadButton = (
    <Button variant="ink" size="sm" onClick={download} loading={pdf.state === "building"}>
      <Icon name="download" size={16} />
      {pdf.state === "building" ? k.building : k.download}
    </Button>
  );
  const pdfError = pdf.state === "error" && (
    <p role="alert" className="field-error">
      {k.errors.pdf}
    </p>
  );
  const panel = <SealPanel c={c} pack={pack} authority={authority} url={url} justSealed={justSealed} pane={pane} />;

  return (
    <div className="sealed">
      <BackToCase c={c} />
      <p data-testid="pack-local-time" className="label sealed-label">
        {sealedLine}
      </p>
      <h1 id="cert-title" ref={heading} tabIndex={-1} className="app-h1 outline-none">
        {h1}
      </h1>
      <p className="app-lead">{lead}</p>
      {/* right over the call, so it is on screen whenever the call is */}
      {headline !== "done" && <SampleCall c={c} />}
      {headline !== "done" && (
        <div className="call-row">
          {headline === "call" ? (
            <>
              <ButtonAnchor href="tel:1930" size="lg">
                <Icon name="phone" />
                {k.call.cta}
              </ButtonAnchor>
              {update && (
                <Button variant="quiet" size="lg" disabled={calling} onClick={markCalled}>
                  {t.report.call.calledCta}
                </Button>
              )}
            </>
          ) : (
            <ButtonAnchor href="https://iasc.ojk.go.id" target="_blank" rel="noopener noreferrer" size="lg">
              {t.caseHome.iasc.cta}
              <Icon name="external" />
              {external}
            </ButtonAnchor>
          )}
        </div>
      )}
      {headline === "call" && callError && (
        <p role="alert" className="field-error">
          {t.step.saveError}
        </p>
      )}
      {pack.version > 1 && (
        <p className="small sealed-version">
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

      {/* Your seal: the case file's pane from 1181 px, else here, under the call row */}
      {pane ? <CasePane>{panel}</CasePane> : panel}

      <section aria-labelledby="docs-title" className="hs-block">
        <div className="block-head">
          <h2 id="docs-title" className="app-h2">
            {k.docs.label}
          </h2>
          {downloadButton}
        </div>
        {pdfError}
        {doc && (
          <>
            <DocTabs docs={docs} at={docs.indexOf(doc)} onPick={setTab} />
            <div className="a4-well">
              {docs.map((d) => (
                <Paper key={d.id} id={`doc-${d.id}`} role="tabpanel" aria-labelledby={`tab-${d.id}`} hidden={d !== doc} tabIndex={0} className="sheet">
                  <div className="a4-head">
                    <span>{d.head}</span>
                  </div>
                  {d.body}
                  <PaperFoot note={d.foot} stampHash={pack.sha256} />
                </Paper>
              ))}
            </div>
            <div className="doc-acts">
              <CopyButton text={doc.copy} label={doc.copyLabel} what={doc.what} />
            </div>
          </>
        )}
      </section>

      {dues.length > 0 && (
        <section aria-labelledby="next-title" className="hs-block">
          <h2 id="next-title" className="app-h2">
            {k.nextTitle}
          </h2>
          <DueList deadlines={dues} tz={c.tz} />
        </section>
      )}

      <section aria-labelledby="ev-title" className="hs-block sealed-ev">
        <h2 id="ev-title" className="app-h2">
          {k.evidence}
        </h2>
        <div className="ev-grid">
          <div>
            <h3>{k.files}</h3>
            {/* the neutral names the record keeps, with their true sizes (never a chat's title or a file's own name) */}
            <ul className="seal-files" data-testid="pack-files">
              {pack.manifest.files.map((m) => (
                <li key={m.sha256 + m.name}>
                  <span className="min-w-0 [overflow-wrap:anywhere]">{m.name}</span>
                  <span>{humanSize(m.size)}</span>
                </li>
              ))}
            </ul>
            <p className="small">{k.neutralNames}</p>
            {originals ? (
              <Button variant="text" onClick={downloadFiles} loading={zip === "building"}>
                <Icon name="download" />
                {zip === "building" ? k.buildingFiles : k.downloadFiles}
              </Button>
            ) : (
              <p className="small">{k.filesGone}</p>
            )}
            {(zip === "error" || zip === "changed") && (
              <p role="alert" className="field-error">
                {zip === "changed" ? k.errors.filesChanged : k.errors.files}
              </p>
            )}
          </div>
          <div>
            <h3>{k.proves}</h3>
            <p>{k.provesBody}</p>
            <h3>{k.notProves}</h3>
            <p>{k.notProvesBody}</p>
          </div>
        </div>
        <div className="ev-more">
          <ButtonLink href={`/case/${c.id}/evidence`} variant="text">
            <Icon name="plus" />
            {k.addMore}
          </ButtonLink>
          <p className="small">{fmt(k.addMoreNote, { v: pack.version + 1 })}</p>
        </div>

        {earlier.length > 0 && (
          <section aria-labelledby="earlier-title" className="earlier">
            <h3 id="earlier-title">{k.earlier}</h3>
            <ul>
              {earlier.map((p) => (
                <li key={p.packId}>
                  {/* local time first, UTC after it (UI gate 2, m10) */}
                  <span>
                    <span className="block">{fmt(k.earlierRow, { v: p.version, time: formatWhen(p.tsaTime, c.tz) })}</span>
                    <span className="small block">{formatUtc(p.tsaTime)}</span>
                  </span>
                  <a href={verifyUrlOf(p.slug)} target="_blank" rel="noopener noreferrer" className="link inline-flex min-h-12 items-center gap-1.5">
                    {k.openVerify}
                    <Icon name="external" size={16} />
                    {external}
                  </a>
                </li>
              ))}
            </ul>
          </section>
        )}
      </section>

      <p role="status" className="sr-only">
        {justSealed ? `${k.done}. ${sealedLine}` : ""}
      </p>
    </div>
  );
}

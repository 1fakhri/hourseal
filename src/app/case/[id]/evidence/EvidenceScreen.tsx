"use client";
import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { ArrowClockwise, CaretDown, CaretUp, CheckCircle, Question, SealCheck, Trash } from "@phosphor-icons/react/dist/ssr";
import { fmt, t } from "@/i18n";
import { buildAiRequest } from "@/lib/ai/request";
import { ExtractionResult } from "@/lib/ai/schema";
import { sha256Hex } from "@/lib/evidence/hash";
import { extractionCurrent, orderedReceipts, type CaseData, type ChatSlot, type ExtractionSlot, type ReceiptSlot } from "@/lib/case/data";
import { humanSize } from "@/lib/case/format";
import { ocrLoad, onOcrLoad, preloadOcr, type OcrLoad } from "@/lib/ocr/ocr";
import { asFile, checkImage, classify, foundKeys, mimeOf, readChat, readReceipt } from "@/lib/case/evidence";
import { applyReview, emptyReviewState } from "@/lib/review/model";
import { saveFields } from "@/lib/review/store";
import { DEMO_DATE_ORDER, DEMO_FILES, DEMO_VICTIM } from "@/lib/demo/start";
import { chosenVictim, extractWait, initialVictim } from "@/lib/case/victim";
import { DemoFilesError, fetchDemoFiles, loadSamples } from "@/lib/demo/files";
import { addFile, deleteFile, saveJson, type LocalCase, type LocalFile } from "@/lib/store/db";
import { OfflineError, postApi } from "@/lib/supabase/api";
import { CaseFrame, type CaseUpdate } from "@/components/case/CaseFrame";
import { CaseFile } from "@/components/case/CaseFile";
import { CaseAside } from "@/components/case/CaseChrome";
import { caseFileRows } from "@/lib/case/caseFile";
import { AiSeesPanel } from "@/components/case/AiSeesPanel";
import { STICKY_BAR, scrollUnderHeader, useHydrated, useTouch } from "@/ui/client";
import { DataError, Notice, Skeleton, StepHeader, StepList, useCaseData } from "@/components/case/step";
import { ExtractTakes } from "@/components/case/ExtractTakes";
import { fmtNodes } from "@/components/review/Beats";
import { Button, ButtonHint } from "@/ui/Button";
import { ButtonLink } from "@/ui/ButtonLink";
import { Choice } from "@/ui/Choice";
import { cn } from "@/ui/cn";

const e = t.evidence;

const CONSENT_SEEN = "gh-consent-seen";

const NOT_LOADING: OcrLoad = { loaded: 0, total: 0, ready: false };
/** The receipt reader's first download (see preloadOcr), for the row that waits on it. */
const useOcrLoad = () => useSyncExternalStore(onOcrLoad, ocrLoad, () => NOT_LOADING);

export function EvidenceScreen({ id }: { id: string }) {
  return (
    <CaseFrame id={id}>
      {(c, update) => <Evidence c={c} update={update} />}
    </CaseFrame>
  );
}

function Evidence({ c, update }: { c: LocalCase; update: CaseUpdate }) {
  const d = useCaseData(c.id);
  return (
    <>
      <div className="max-w-[640px]">
        <StepHeader c={c} at="evidence" title={e.title} lead={e.lead} />
      </div>
      {d.state === "loading" && (
        <div className="max-w-[640px]">
          <Skeleton label={t.step.loading} blocks={["h-36", "h-48", "h-24"]} />
        </div>
      )}
      {d.state === "error" && (
        <div className="max-w-[640px]">
          <DataError onRetry={d.retry} />
        </div>
      )}
      {d.state === "ready" && <Loaded key={d.version} c={c} update={update} initial={d.data} reload={d.retry} publish={d.set} />}
    </>
  );
}

type Err = { id: number; text: string };
type Progress = { step: number; failed?: boolean };

const why = (x: unknown) => (x instanceof Error && x.message ? x.message : "unknown error");

/**
 * The sample files being added, per case, for the whole page (R6 review m8): a screen that remounts mid-load (Back and
 * Forward) waits for the try already running and then reloads the case, instead of starting a second one.
 */
const samplesInFlight = new Map<string, Promise<void>>();

function Loaded({
  c,
  update,
  initial,
  reload,
  publish,
}: {
  c: LocalCase;
  update: CaseUpdate;
  initial: CaseData;
  reload: () => void;
  /** hands each change to the case shell's copy (the top bar's case name) */
  publish: (f: (d: CaseData) => CaseData) => void;
}) {
  const router = useRouter();
  const [data, setData] = useState(initial);
  const ref = useRef(initial);
  const [reading, setReading] = useState<Set<string>>(new Set());
  const [errors, setErrors] = useState<Err[]>([]);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [apiError, setApiError] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const errId = useRef(1);
  const caseRef = useRef(c);
  useEffect(() => {
    caseRef.current = c;
  }, [c]);
  // /demo sends the judge here (?demo=1) to an empty demo case: the sample files are added on arrival (below)
  const [arriving] = useState(() => c.isDemo && initial.files.length === 0 && new URLSearchParams(window.location.search).get("demo") === "1");
  const [samples, setSamples] = useState<"idle" | "loading" | "failed">("idle");
  const samplesBusy = useRef(false);
  const preloadReader = () => {
    const saveData = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData;
    if (!saveData) preloadOcr(c.country === "id" ? ["eng", "ind"] : ["eng"]);
  };
  // the receipt reader downloads while the user picks files (not on a data saver, and not once a receipt is read).
  // Not on a demo arrival: its ~6 MB held back the sample receipts' font (fix-demo-flake); there the reader starts when
  // the first sample receipt is read, after the files are listed (R6 review I3, demo.spec)
  const needsReader = initial.receipts.length === 0;
  useEffect(() => {
    if (needsReader && !arriving) preloadReader();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [needsReader, arriving, c.country]);

  const mutate = (f: (d: CaseData) => CaseData) => {
    ref.current = f(ref.current);
    setData(ref.current);
    const next = ref.current;
    publish(() => next);
    return ref.current;
  };
  const fail = (text: string) => setErrors((xs) => [...xs, { id: errId.current++, text }]);
  const markReading = (fid: string, on: boolean) =>
    setReading((s) => {
      const n = new Set(s);
      if (on) n.add(fid);
      else n.delete(fid);
      return n;
    });
  /** Any change to the files sends the case back to this step (the extraction no longer matches them). */
  const backToEvidence = async () => {
    if (caseRef.current.status !== "evidence") await update({ ...caseRef.current, status: "evidence" }).catch(() => {});
  };

  async function add(file: File, addedAt: string, dateOrder?: ChatSlot["dateOrder"]) {
    const kind = classify(file);
    if (!kind) return fail(fmt(e.errors.notSupported, { name: file.name }));
    if (kind === "receipt") {
      try {
        checkImage(file);
      } catch (x) {
        return fail(fmt(e.errors.read, { name: file.name, why: why(x) }));
      }
    }
    let sha256: string;
    try {
      sha256 = await sha256Hex(file);
    } catch (x) {
      return fail(fmt(e.errors.read, { name: file.name, why: why(x) }));
    }
    if (ref.current.files.some((f) => f.sha256 === sha256)) return fail(fmt(e.errors.duplicate, { name: file.name }));
    const lf: LocalFile = {
      id: crypto.randomUUID(),
      caseId: c.id,
      kind,
      name: file.name,
      mime: mimeOf(file, kind),
      size: file.size,
      sha256,
      blob: file,
      addedAt,
    };
    try {
      await addFile(lf);
    } catch {
      return fail(fmt(e.errors.storage, { name: file.name }));
    }
    mutate((d) => ({ ...d, files: [...d.files, lf] }));
    await backToEvidence();
    markReading(lf.id, true);
    try {
      if (kind === "chat_export") {
        let slot: ChatSlot;
        try {
          slot = await readChat(file, lf.id, c.tz, dateOrder);
        } catch (x) {
          await deleteFile(lf.id).catch(() => {});
          mutate((d) => ({
            ...d,
            files: d.files.filter((f) => f.id !== lf.id),
          }));
          return fail(fmt(e.errors.read, { name: file.name, why: why(x) }));
        }
        if (!slot.messages.some((m) => !m.system)) {
          await deleteFile(lf.id).catch(() => {});
          mutate((d) => ({
            ...d,
            files: d.files.filter((f) => f.id !== lf.id),
          }));
          return fail(fmt(e.errors.noMessages, { name: file.name }));
        }
        // the earlier answer or the demo's victim ("This is me" from the start, no extra tap); never a lone sender
        // (re-check X5): the picker stays visible and changeable, and with nobody chosen extraction waits (S2b item 3)
        const start = initialVictim(slot.senders, ref.current.chat?.victim, c.isDemo ? DEMO_VICTIM[c.country] : undefined);
        if (start) slot.victim = start;
        const next = mutate((d) => ({ ...d, chat: slot }));
        await saveJson(c.id, "chat", next.chat);
      } else {
        let slot: ReceiptSlot;
        try {
          slot = await readReceipt(file, lf.id, c.country);
        } catch {
          slot = {
            fileId: lf.id,
            fields: {
              amount: null,
              currency: null,
              time: null,
              ref: null,
              payee: null,
              payer: null,
              bank: null,
              account: null,
              payeeName: null,
              payerName: null,
              payerBank: null,
              payerAccount: null,
            },
            width: 1,
            height: 1,
            failed: true,
          };
        }
        const next = mutate((d) => ({
          ...d,
          receipts: [...d.receipts.filter((r) => r.fileId !== lf.id), slot],
        }));
        await saveJson(c.id, "receipts", next.receipts);
      }
    } catch {
      fail(fmt(e.errors.storage, { name: file.name }));
    } finally {
      markReading(lf.id, false);
    }
  }

  /** `dateOrder` only for the sample files, which know how their dates are written; a person's own chat is asked. */
  async function addAll(list: FileList | File[], dateOrder?: ChatSlot["dateOrder"]) {
    setApiError(null);
    setNotice("");
    // chats first, so receipts are read with the chat already known
    // the order the files were chosen (chats first, then by name) is their order on the case: the first
    // receipt is the one sent with the AI request, whatever finishes reading first
    const files = Array.from(list).sort((a, b) => Number(classify(b) === "chat_export") - Number(classify(a) === "chat_export") || a.name.localeCompare(b.name));
    const base = clock.wall();
    await Promise.all(files.map((f, i) => add(f, new Date(base + i).toISOString(), dateOrder)));
  }

  async function remove(f: LocalFile) {
    try {
      await deleteFile(f.id);
    } catch {
      return fail(fmt(e.errors.storage, { name: f.name }));
    }
    const next = mutate((d) => ({
      ...d,
      files: d.files.filter((x) => x.id !== f.id),
      receipts: d.receipts.filter((r) => r.fileId !== f.id),
      chat: d.chat?.fileId === f.id ? undefined : d.chat,
    }));
    await Promise.all([saveJson(c.id, "receipts", next.receipts), saveJson(c.id, "chat", next.chat ?? null)]).catch(() => {});
    await backToEvidence();
    setNotice(fmt(e.files.removed, { name: f.name }));
  }

  async function chooseOrder(order: "dmy" | "mdy") {
    const chat = ref.current.chat;
    const file = ref.current.files.find((f) => f.id === chat?.fileId);
    if (!chat || !file) return;
    try {
      const slot = await readChat(asFile(file), file.id, c.tz, order);
      slot.victim = chat.victim;
      const next = mutate((d) => ({ ...d, chat: slot }));
      await saveJson(c.id, "chat", next.chat);
    } catch (x) {
      fail(fmt(e.errors.read, { name: file.name, why: why(x) }));
    }
  }

  async function chooseVictim(name: string) {
    const next = mutate((d) => (d.chat ? { ...d, chat: { ...d.chat, victim: name } } : d));
    await saveJson(c.id, "chat", next.chat).catch(() => fail(t.step.saveError));
  }

  // exactly what will be sent: built from a copy of the case's token map
  const receipts = useMemo(() => orderedReceipts(data).filter((r) => !r.failed), [data]);
  const preview = useMemo(() => {
    const chat = data.chat;
    if (!chat && !receipts.length) return null;
    const map = new Map(data.map);
    const req = buildAiRequest({
      caseId: c.id,
      country: c.country,
      messages: chat?.messages ?? [],
      senders: chat?.senders ?? [],
      receipts: receipts.map((r) => r.fields),
      victim: chosenVictim(chat),
      map,
    });
    return { ...req, map };
  }, [data.chat, data.map, receipts, c.id, c.country]);

  /**
   * The demo case's sample files (on arrival, "Use the sample files", or "Try again"): one try at a time, per case for
   * the whole page (samplesInFlight), and only the samples the case does not hold yet (same name and size), so pressing
   * it after removing one adds that one back, never a second copy (R6 review m7, m8).
   */
  async function addSamples() {
    if (!c.isDemo || samplesBusy.current) return;
    samplesBusy.current = true;
    setSamples("loading");
    const running = samplesInFlight.get(c.id);
    if (running) {
      // an earlier screen's try: its files land in this case's store, so read the case again once it ends
      await running.catch(() => {});
      samplesBusy.current = false;
      reload();
      return;
    }
    const missing = (files: File[]) => files.filter((f) => !ref.current.files.some((x) => x.name === f.name && x.size === f.size));
    const run = loadSamples({ build: () => fetchDemoFiles(c.country, c.openedAt), add: (f) => addAll(missing(f), DEMO_DATE_ORDER) });
    samplesInFlight.set(c.id, run);
    try {
      await run;
      setSamples("idle");
    } catch (x) {
      // the files could not be made (a download failed or never ended): say so and offer "Try again", never an
      // empty list forever
      setSamples(x instanceof DemoFilesError ? "failed" : "idle");
      if (!(x instanceof DemoFilesError)) fail(t.step.saveError);
    } finally {
      samplesBusy.current = false;
      if (samplesInFlight.get(c.id) === run) samplesInFlight.delete(c.id);
    }
  }
  // every sample is in: "Use the sample files" has nothing left to add (R6 review m7)
  const samplesIn = c.isDemo && DEMO_FILES[c.country].every((n) => data.files.some((f) => f.name === n));

  // /demo sends the judge here with the sample files already added; "Extract the details" stays theirs to press
  const autoLoaded = useRef(false);
  useEffect(() => {
    if (!arriving || autoLoaded.current) return;
    autoLoaded.current = true;
    void addSamples();
    // once, on arrival
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const busy = reading.size > 0;
  const needsOrder = !!data.chat?.ambiguous && !data.chat.orderChosen;
  const hasInput = !!data.chat || receipts.length > 0 || data.receipts.length > 0;
  const blocked = extractWait({ hasInput, busy, needsOrder, chat: data.chat });
  const current = extractionCurrent(data);
  const stale = !!data.extraction && !current;

  async function extract() {
    if (blocked || progress) return;
    setApiError(null);
    const t0 = clock();
    try {
      setProgress({ step: 0 }); // receipts are read as they are added; nothing left to wait for here
      setProgress({ step: 1 });
      const map = new Map(ref.current.map);
      const chat = ref.current.chat;
      const rs = orderedReceipts(ref.current).filter((r) => !r.failed);
      const req = buildAiRequest({
        caseId: c.id,
        country: c.country,
        messages: chat?.messages ?? [],
        senders: chat?.senders ?? [],
        receipts: rs.map((r) => r.fields),
        victim: chosenVictim(chat),
        map,
      });
      await saveJson(c.id, "tokenMap", map);
      setProgress({ step: 2 });
      let res: Response;
      try {
        res = await postApi("/api/extract", req.body);
      } catch (x) {
        throw new ApiFail(x instanceof OfflineError ? e.api.offline : e.api.busy);
      }
      if (!res.ok) {
        const msg =
          {
            401: e.api.session,
            403: e.api.forbidden,
            413: e.api.tooLarge,
            429: e.api.slow,
            400: e.api.bad,
          }[res.status] ?? e.api.busy;
        throw new ApiFail(msg);
      }
      const parsed = ExtractionResult.safeParse(await res.json().catch(() => null));
      if (!parsed.success) throw new ApiFail(e.api.busy);
      setProgress({ step: 3 });
      const { country: inCountry, chat: inChat, receipt: inReceipt, victimSender } = req.body;
      const slot: ExtractionSlot = {
        result: parsed.data,
        input: { country: inCountry, chat: inChat, receipt: inReceipt, ...(victimSender ? { victimSender } : {}) },
        at: new Date().toISOString(),
        ms: Math.round(clock() - t0),
        windowed: req.chat.windowed,
        kept: req.chat.kept,
        total: req.chat.total,
        fileIds: ref.current.files.map((f) => f.id),
      };
      const review = emptyReviewState();
      const view = applyReview(
        {
          x: slot.result,
          ...(slot.input ? { input: slot.input } : {}),
          receipts: rs.map((r) => ({ fileId: r.fileId, fields: r.fields })),
          map,
          opts: {
            tz: c.tz,
            country: c.country,
            messages: chat?.messages ?? [],
          },
        },
        review,
      );
      await saveJson(c.id, "extraction", slot);
      await saveJson(c.id, "review", review);
      await saveFields(c.id, view.fields);
      mutate((d) => ({
        ...d,
        extraction: slot,
        map,
        review,
        fields: view.fields,
      }));
      await update({ ...caseRef.current, status: "review" });
      router.push(`/case/${c.id}/review`);
      setProgress(null); // the router may keep this screen for Back: it then shows "Check what we found"
    } catch (x) {
      setProgress((p) => (p ? { ...p, failed: true } : p));
      setApiError(x instanceof ApiFail ? x.message : t.step.saveError);
    }
  }

  const chatFile = data.chat?.fileId;
  const sealedIn = (fid: string) => data.packs.find((p) => p.fileIds.includes(fid))?.version;

  return (
    <>
      <CaseAside>
        <CaseFile title={t.shell.caseFile.title} note={t.shell.caseFile.note} rows={caseFileRows(c, data, "evidence")} />
      </CaseAside>
      {/* the task column: 640 under 1080; from 1080 the 8 content columns, so its rules end at the rail's gutter (ruling 1) */}
      <div className="flex max-w-[640px] flex-col gap-8 lg:max-w-none">
        <Consent hasFiles={data.files.length > 0} />

        {errors.length > 0 && (
          <ul className="flex flex-col gap-3" aria-label="Problems with your files">
            {errors.map((x) => (
              <li key={x.id}>
                <Notice
                  tone="mismatch"
                  alert
                  action={
                    <Button variant="text" className="shrink-0 self-start" onClick={() => setErrors((xs) => xs.filter((y) => y.id !== x.id))}>
                      {e.errors.dismiss}
                    </Button>
                  }
                >
                  {x.text}
                </Notice>
              </li>
            ))}
          </ul>
        )}

        {samples === "loading" && data.files.length === 0 && (
          <p role="status" className="text-ink-2">
            {e.samples.adding}
          </p>
        )}
        {samples === "failed" && (
          <Notice
            tone="mismatch"
            alert
            action={
              <Button variant="line" onClick={() => void addSamples()} className="shrink-0 self-start">
                <ArrowClockwise size={20} aria-hidden="true" />
                {t.step.retry}
              </Button>
            }
          >
            {e.samples.failed}
          </Notice>
        )}

        <DropZone onFiles={addAll} compact={data.files.length > 0} samples={c.isDemo && !samplesIn ? { add: addSamples, loading: samples === "loading" } : null} />

        <p role="status" className="sr-only">
          {notice}
        </p>

        {data.files.length > 0 && (
          <section aria-labelledby="files-title" className="flex flex-col gap-2">
            <h2 id="files-title">{e.files.title}</h2>
            <ul aria-label={e.files.title} className="flex flex-col border-b border-line">
              {data.files.map((f) => (
                <FileRow
                  key={f.id}
                  f={f}
                  reading={reading.has(f.id)}
                  chat={f.id === chatFile ? data.chat : undefined}
                  receipt={data.receipts.find((r) => r.fileId === f.id)}
                  unused={f.kind === "chat_export" && f.id !== chatFile}
                  sealed={sealedIn(f.id)}
                  onRemove={() => remove(f)}
                />
              ))}
            </ul>
          </section>
        )}

        {data.chat && needsOrder && <DateOrder chat={data.chat} onChoose={chooseOrder} />}
        {data.chat && <VictimPicker chat={data.chat} role={c.role} onChoose={chooseVictim} settled={!busy && !needsOrder} />}
      </div>

      {preview && (
        <div className="case-full">
          <AiSeesPanel
            body={preview.body}
            map={preview.map}
            windowed={preview.chat.windowed ? { kept: preview.chat.kept, total: preview.chat.total } : undefined}
            receiptCount={receipts.length}
            country={c.country}
            tz={c.tz}
            victim={chosenVictim(data.chat)}
            dateAmbiguous={needsOrder}
            raws={preview.chat.raws}
          />
        </div>
      )}

      {/* on phones the section dissolves into the page column, so its sticky bar can stay on screen while you scroll */}
      <section aria-labelledby="extract-title" className="flex max-w-[640px] flex-col gap-4 max-md:contents lg:max-w-none">
        <h2 id="extract-title" className="sr-only">
          {e.extract.cta}
        </h2>
        {progress && (
          <div className="flex flex-col gap-3 border-t border-line pt-6">
            {!progress.failed && <ExtractTakes />}
            <StepList
              label={e.extract.progressLabel}
              steps={e.extract.steps}
              current={progress.step}
              failed={progress.failed}
              states={{
                done: e.extract.done,
                current: e.extract.current,
                upcoming: e.extract.upcoming,
              }}
            />
          </div>
        )}
        {apiError && (
          <Notice tone="mismatch" alert>
            {apiError}
          </Notice>
        )}
        {current && !progress ? (
          <>
            <p className="flex items-center gap-2 text-ink">
              <CheckCircle size={22} aria-hidden="true" className="shrink-0 text-ok" />
              {e.extract.ready}
            </p>
            <div data-sticky-bar className={STICKY_BAR}>
              <ButtonLink href={`/case/${c.id}/review`} size="lg" className="w-full sm:w-auto">
                {e.extract.readyCta}
              </ButtonLink>
            </div>
          </>
        ) : progress && !progress.failed ? null : (
          // while extracting, the step list above is the progress: no disabled button under it
          <>
            {stale && !progress && <Notice tone="check">{e.extract.stale}</Notice>}
            <div data-sticky-bar className={STICKY_BAR}>
              <Button
                size="lg"
                className="w-full sm:w-auto"
                disabled={!!blocked}
                aria-describedby={blocked ? "extract-why" : undefined}
                onClick={() => {
                  setProgress(null);
                  void extract();
                }}
              >
                {e.extract.cta}
              </Button>
              {/* a waiting primary says what it waits for (taste-6 ruling 7) */}
              {blocked && <ButtonHint id="extract-why">{blocked}</ButtonHint>}
            </div>
          </>
        )}
      </section>
    </>
  );
}

/** The one primary action of the screen: in the flow on desktop, a sticky bar at the bottom on phones. */

class ApiFail extends Error {}
const clock = Object.assign(() => performance.now(), {
  wall: () => Date.now(),
});

/**
 * What happens to the user's data. In full the first time; once seen (on this device, or when the case already has
 * files) it folds to one line that opens to the full note. Information on the ground: no box, no shield icon.
 */
const wideQuery = () => window.matchMedia("(min-width: 1080px)");
/** "phone" under 1080 px, "device" from 1080: a laptop is not a phone (taste-7 ruling 5). */
function DeviceWord() {
  const wide = useSyncExternalStore(
    (cb) => {
      const m = wideQuery();
      m.addEventListener("change", cb);
      return () => m.removeEventListener("change", cb);
    },
    () => wideQuery().matches,
    () => false,
  );
  return <>{wide ? e.consent.device : e.consent.phone}</>;
}

function Consent({ hasFiles }: { hasFiles: boolean }) {
  const c = e.consent;
  // read once when the screen mounts (this component only renders in the browser, after the case data loads)
  const [seen] = useState(() => {
    try {
      return localStorage.getItem(CONSENT_SEEN) === "1";
    } catch {
      return false;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(CONSENT_SEEN, "1");
    } catch {
      /* private window: show it in full again next time */
    }
  }, []);
  const full = (
    <>
      <ul className="flex list-disc flex-col gap-2 pl-5 text-small text-ink marker:text-ink-2">
        {c.lines.map((l) => (
          <li key={l}>{fmtNodes(l, { device: <DeviceWord /> })}</li>
        ))}
      </ul>
      <details className="disc">
        <summary>
          <span className="disc-label">{c.more}</span>
          <CaretDown aria-hidden="true" />
        </summary>
        <div className="mt-1 flex flex-col gap-2 text-small text-ink-2">
          {c.note.map((p) => (
            <p key={p}>{p}</p>
          ))}
        </div>
      </details>
    </>
  );

  if (seen || hasFiles)
    return (
      <details data-consent="short" className="disc border-y border-line py-1">
        <summary className="w-full justify-between gap-3 text-ink!">
          <span className="min-w-0 flex-1 text-small">{fmtNodes(c.short, { device: <DeviceWord /> })}</span>
          <span className="sr-only">{c.shortMore}</span>
          <CaretDown aria-hidden="true" className="text-brand" />
        </summary>
        <div className="flex flex-col gap-3 pb-4 pt-2">
          <h2 className="sr-only">{c.title}</h2>
          {full}
        </div>
      </details>
    );

  return (
    <section data-consent="full" aria-labelledby="consent-title" className="flex flex-col gap-3 border-y border-line py-5">
      <h2 id="consent-title" className="q">
        {c.title}
      </h2>
      {full}
    </section>
  );
}

function DropZone({
  onFiles,
  compact,
  samples,
}: {
  onFiles: (f: FileList | File[], dateOrder?: ChatSlot["dateOrder"]) => Promise<void>;
  compact: boolean;
  /** a demo case: "Use the sample files" (Loaded's addSamples, which shows its own progress and failure) */
  samples: { add: () => Promise<void>; loading: boolean } | null;
}) {
  const [over, setOver] = useState(false);
  const hydrated = useHydrated();
  const touch = useTouch();
  const input = useRef<HTMLInputElement>(null);

  // a file dropped outside the zone must never make the browser open it and leave the case
  useEffect(() => {
    const stop = (ev: Event) => ev.preventDefault();
    window.addEventListener("dragover", stop);
    window.addEventListener("drop", stop);
    return () => {
      window.removeEventListener("dragover", stop);
      window.removeEventListener("drop", stop);
    };
  }, []);

  return (
    <section aria-labelledby="drop-title" className="flex flex-col gap-4">
      {/* information, not a box: the heading, what to add, the actions and the privacy sentence beside them. A file
          dragged over the page outlines the zone in the brand ink (the only time it has an edge) */}
      <div
        data-drop-zone
        data-over={over || undefined}
        onDragOver={(ev) => {
          ev.preventDefault();
          if (hydrated) setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(ev) => {
          ev.preventDefault();
          setOver(false);
          if (hydrated) void onFiles(ev.dataTransfer.files);
        }}
        className={cn(
          "flex flex-col gap-4 rounded-[10px] outline-2 outline-offset-[10px] transition-[outline-color] duration-150 [outline-style:dashed]",
          over ? "outline-brand" : "outline-transparent",
        )}
      >
        <div className="flex flex-col gap-1">
          <h2 id="drop-title">{over ? e.drop.over : touch ? e.drop.titleTouch : e.drop.title}</h2>
          <p className="text-ink-2">{e.drop.body}</p>
        </div>
        <input
          ref={input}
          type="file"
          multiple
          accept=".zip,.txt,text/plain,application/zip,image/png,image/jpeg,image/webp"
          aria-label={e.drop.chooseLabel}
          className="sr-only"
          tabIndex={-1}
          disabled={!hydrated}
          onChange={(ev) => {
            if (ev.target.files) void onFiles(ev.target.files);
            ev.target.value = "";
          }}
        />
        <div className="flex flex-col items-stretch gap-2 sm:flex-row sm:items-center sm:gap-7">
          <Button variant={compact ? "line" : "primary"} disabled={!hydrated} onClick={() => input.current?.click()} className="w-full sm:w-auto">
            {hydrated ? e.drop.choose : e.drop.loading}
          </Button>
          {samples && (
            <Button variant="text" disabled={!hydrated} loading={samples.loading} onClick={() => void samples.add()} className="self-start">
              {e.drop.demo}
            </Button>
          )}
        </div>
        {/* the files promise, said once, next to the upload (taste-2 ruling 7) */}
      </div>
      <HowTo empty={!compact} />
    </section>
  );
}

/** How to export the chat: open on an empty case (the hardest step for most people), with iPhone and Android tabs. */
function HowTo({ empty }: { empty: boolean }) {
  const h = e.howto;
  const uid = useId();
  // open while the case is empty; folds when files arrive (the demo adds its own), unless the user chose
  const [chosen, setChosen] = useState<boolean | null>(null);
  const open = chosen ?? empty;
  // the phone's own system first (this component renders in the browser only)
  const [tab, setTab] = useState<"ios" | "android">(() => (typeof navigator !== "undefined" && /android/i.test(navigator.userAgent) ? "android" : "ios"));
  const tabs = [
    { key: "ios", name: h.ios, steps: h.iosSteps },
    { key: "android", name: h.android, steps: h.androidSteps },
  ] as const;
  const active = tabs.find((x) => x.key === tab)!;
  const onKey = (ev: KeyboardEvent<HTMLDivElement>) => {
    if (ev.key !== "ArrowLeft" && ev.key !== "ArrowRight" && ev.key !== "Home" && ev.key !== "End") return;
    ev.preventDefault();
    const next = tab === "ios" ? "android" : "ios";
    setTab(next);
    document.getElementById(`${uid}-${next}`)?.focus();
  };
  return (
    <details
      open={open}
      onToggle={(ev) => {
        if (ev.currentTarget.open !== open) setChosen(ev.currentTarget.open);
      }}
      className="disc"
    >
      <summary>
        <span className="disc-label">{h.title}</span>
        <CaretDown aria-hidden="true" />
      </summary>
      <div className="flex flex-col gap-4 pb-2 pt-2">
        {/* a content switch is a segmented control, never tabs over a rule like the step nav (taste-6 ruling 3) */}
        <div role="tablist" aria-label={h.tabs} onKeyDown={onKey} className="seg">
          {tabs.map((x) => (
            <button
              key={x.key}
              id={`${uid}-${x.key}`}
              type="button"
              role="tab"
              aria-selected={tab === x.key}
              aria-controls={`${uid}-panel`}
              tabIndex={tab === x.key ? 0 : -1}
              onClick={() => setTab(x.key)}
              className="min-w-28"
            >
              {x.name}
            </button>
          ))}
        </div>
        {/* the panel is a plain wrapper: an <ol> can't take the tabpanel role and keep its list items */}
        <div id={`${uid}-panel`} role="tabpanel" aria-labelledby={`${uid}-${tab}`}>
          <ol className="steps-ol text-ink">
            {active.steps.map((step) => (
              <li key={step}>
                <span>{step}</span>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </details>
  );
}

/**
 * A file name on one line, shortened in the middle so the start and the extension stay readable
 * ("WhatsApp Chat with Vik…Das.txt"); never broken mid-word. The full name is in the text and the tooltip.
 */
function MiddleName({ name, className }: { name: string; className?: string }) {
  const cut = Math.max(0, name.length - 12);
  return (
    <span title={name} className={cn("flex min-w-0 whitespace-pre", className)}>
      <span className="truncate">{name.slice(0, cut)}</span>
      <span className="shrink-0">{name.slice(cut)}</span>
    </span>
  );
}

function FileRow({
  f,
  reading,
  chat,
  receipt,
  unused,
  sealed,
  onRemove,
}: {
  f: LocalFile;
  reading: boolean;
  chat?: ChatSlot;
  receipt?: ReceiptSlot;
  unused: boolean;
  sealed?: number;
  onRemove: () => void;
}) {
  const [print, setPrint] = useState(false);
  const reader = useOcrLoad();
  const printId = useId();
  let status: ReactNode = null;
  const downloading = reading && f.kind !== "chat_export" && !reader.ready && reader.total > 0 && reader.loaded < reader.total;
  const starting = reading && f.kind !== "chat_export" && !reader.ready && reader.total > 0 && !downloading;
  const bar = <span aria-hidden="true" className="gh-progress relative h-[3px] w-16 shrink-0 overflow-hidden rounded-full text-brand" />;
  if (starting) {
    // every byte is in: the reader starts up (a moment, no bytes to count)
    status = (
      <span className="flex items-center gap-2 text-ink-2">
        {bar}
        {e.files.readerStarting}
      </span>
    );
  } else if (downloading) {
    // the first receipt waits on the reader's one-time download: say how far it is
    const pct = Math.min(99, Math.floor((reader.loaded / reader.total) * 100));
    status = (
      <span className="flex items-center gap-2 text-ink-2">
        <span role="progressbar" aria-label={e.files.readerLabel} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} className="relative h-[3px] w-16 shrink-0 overflow-hidden rounded-full bg-line">
          <span className="absolute inset-y-0 left-0 rounded-full bg-brand transition-[width] duration-300" style={{ width: `${pct}%` }} />
        </span>
        {fmt(e.files.readerLoading, { pct, size: humanSize(reader.total) })}
      </span>
    );
  } else if (reading) {
    status = (
      <span className="flex items-center gap-2 text-ink-2">
        {bar}
        {f.kind === "chat_export" ? e.files.reading : e.files.readingReceipt}
      </span>
    );
  } else if (unused) {
    status = <span className="text-ink-2">{e.files.notUsed}</span>;
  } else if (chat) {
    const people = chat.senders.slice(0, 3).join(", ") + (chat.senders.length > 3 ? "…" : "");
    status = (
      <span className="flex flex-col gap-0.5">
        <span className="text-ink">
          {fmt(e.files.chatRead, {
            n: chat.messages.filter((m) => !m.system).length,
            senders: people,
          })}
        </span>
        {chat.mediaCount > 0 && <span className="text-ink-2">{fmt(e.files.chatMedia, { n: chat.mediaCount })}</span>}
      </span>
    );
  } else if (receipt) {
    const keys = foundKeys(receipt);
    status = keys.length ? (
      <span className="text-ink">
        {fmt(e.files.receiptRead, {
          found: keys.map((k) => e.files.receiptFound[k]).join(", "),
        })}
      </span>
    ) : (
      <span className="flex items-start gap-2 font-medium text-needs">
        <Question size={20} aria-hidden="true" className="mt-px shrink-0" />
        {e.files.receiptNothing}
      </span>
    );
  }
  return (
    <li className="flex items-start gap-3 border-t border-line py-3">
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <MiddleName name={f.name} className="font-medium text-ink" />
        {/* what it is and its size, as a sentence (no middle-dot meta), then the fingerprint toggle */}
        <span className="flex flex-wrap items-center gap-x-4 text-small text-ink-2">
          <span>
            {e.files.kind[f.kind]}, <span className="num">{humanSize(f.size)}</span>
          </span>
          {/* 48 px tall, overlapping the plain text above and below so the line keeps its height */}
          <button
            type="button"
            aria-expanded={print}
            aria-controls={printId}
            onClick={() => setPrint((v) => !v)}
            className="relative z-[1] -my-3.5 inline-flex min-h-12 items-center gap-1 text-small font-medium text-brand hover:underline hover:underline-offset-4"
          >
            {e.files.fingerprint}
            {/* the visible words start the accessible name; the file name tells the rows apart */}
            <span className="sr-only"> {fmt(e.files.fingerprintFor, { name: f.name })}</span>
            {print ? <CaretUp size={16} aria-hidden="true" /> : <CaretDown size={16} aria-hidden="true" />}
          </button>
        </span>
        <span id={printId} hidden={!print} className="flex flex-col gap-1 pt-1">
          {print && (
            <>
              {/* the SHA-256 is a standalone identifier: the mono, on the ground; 32 digits a line, so the 64 split evenly and
                  never leave two digits alone on a second line (R2 review, Minor 13) */}
              <code className="max-w-[calc(32ch+0.64em)] select-all font-mono text-[14px] leading-[22px] tracking-[0.02em] text-ink" style={{ wordBreak: "break-all" }}>
                {f.sha256}
              </code>
              <span className="text-small text-ink-2">{e.files.fingerprintWhat}</span>
            </>
          )}
        </span>
        {status && <span className="pt-1 text-small">{status}</span>}
      </div>
      {sealed ? (
        <span className="mt-0.5 inline-flex shrink-0 items-center gap-1.5 text-small font-medium text-ok">
          <SealCheck size={18} aria-hidden="true" />
          {fmt(e.files.sealed, { v: sealed })}
        </span>
      ) : (
        <Button variant="text" className="-mt-2.5 shrink-0" disabled={reading} aria-label={fmt(e.files.removeLabel, { name: f.name })} onClick={onRemove}>
          <Trash size={20} aria-hidden="true" />
          <span className="max-sm:sr-only">{e.files.remove}</span>
        </Button>
      )}
    </li>
  );
}

/**
 * The chat's dates read either way: which comes first. A question with two answers in the radio-row style, each with
 * its example ("05/11 = 5 November"); an answer re-reads the chat at once, so each is a button (arrow keys on a radio
 * group would answer before the user has chosen).
 */
function DateOrder({ chat, onChoose }: { chat: ChatSlot; onChoose: (o: "dmy" | "mdy") => void }) {
  const d = e.dateOrder;
  const first = chat.messages[0];
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(first?.at ?? "");
  // parsed day-first by default: the export printed day/month
  const [a, b, y] = m ? [m[3], m[2], m[1]] : ["01", "02", "2026"];
  const name = (day: string, mon: string) =>
    new Intl.DateTimeFormat("en-GB", {
      day: "numeric",
      month: "long",
      timeZone: "UTC",
    }).format(new Date(Date.UTC(Number(y), Number(mon) - 1, Number(day))));
  const uid = useId();
  return (
    <section aria-labelledby={`${uid}-t`} data-date-order className="flex flex-col gap-1 border-t border-line pt-6">
      <h2 id={`${uid}-t`} className="q">
        {d.title}
      </h2>
      <p className="text-small text-ink-2">{fmt(d.body, { example: `${a}/${b}/${y}` })}</p>
      <div className="choices mt-2">
        {(
          [
            ["dmy", d.dmy, name(a, b)],
            ["mdy", d.mdy, name(b, a)],
          ] as const
        ).map(([order, label, example]) => (
          <button key={order} type="button" onClick={() => onChoose(order)} className="choice">
            <span className="choice-dot" aria-hidden="true" />
            <span className="min-w-0">
              {label}
              <span className="choice-hint">
                <span className="num">
                  {a}/{b}
                </span>{" "}
                = {example}
              </span>
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}

export function VictimPicker({
  chat,
  role,
  onChoose,
  settled = true,
}: {
  chat: ChatSlot;
  role: LocalCase["role"];
  onChoose: (n: string) => void;
  /** nothing above it still changes height (no file still being read, no date-order question): it can land */
  settled?: boolean;
}) {
  const v = e.victim;
  const uid = useId();
  // no "I'd rather not say": the chat is read only once the victim is chosen (S2b item 3)
  const options = chat.senders.map((s) => ({ value: s, label: s }));
  const none = !chosenVictim(chat);
  const ref = useRef<HTMLFieldSetElement>(null);
  // when it appears waiting for an answer, it lands in a clean place (U4 item 9): its question just under the sticky
  // header, the file list wholly above it, never half cut; once the rows above it are done changing height (a receipt
  // still being read grows). Once only; a picker already answered (the demo's, an earlier answer) stays where the
  // page is
  const asked = useRef(false);
  useEffect(() => {
    if (asked.current || !none || !settled || !ref.current) return;
    asked.current = true;
    scrollUnderHeader(ref.current);
  }, [none, settled]);
  return (
    <fieldset
      ref={ref}
      aria-describedby={none ? `${uid}-help ${uid}-required` : `${uid}-help`}
      data-victim-picker={none ? "required" : "chosen"}
      className="m-0 min-w-0 border-0 border-t border-line p-0 pt-6"
    >
      <legend className="float-left w-full p-0">
        <span className="q">{role === "victim" ? v.victim : v.family}</span>
      </legend>
      <p id={`${uid}-help`} className="clear-both pt-1 text-small text-ink-2">
        {v.help}
      </p>
      {none && (
        <p id={`${uid}-required`} className="flex items-start gap-2 pt-1 text-small font-medium text-needs">
          <Question size={20} aria-hidden="true" className="mt-px shrink-0" />
          {role === "victim" ? v.required : v.requiredFamily}
        </p>
      )}
      <div className="choices mt-2">
        {options.map((o) => {
          const checked = chat.victim === o.value;
          return (
            <Choice key={o.value} name={`${uid}-victim`} value={o.value} checked={checked} onChange={() => onChoose(o.value)} hint={checked ? (role === "victim" ? v.me : v.them) : undefined}>
              {o.label}
            </Choice>
          );
        })}
      </div>
    </fieldset>
  );
}

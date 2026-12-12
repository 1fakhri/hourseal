"use client";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import * as Tabs from "@radix-ui/react-tabs";
import { ArrowSquareOut, CheckCircle, DownloadSimple, ListChecks, Phone, WarningOctagon } from "@phosphor-icons/react/dist/ssr";
import { fmt, t } from "@/i18n";
import { caseMetaOf, currentPack, fieldsChangedSince, orderedReceipts, verifyUrlOf, type CaseData, type PackRecord } from "@/lib/case/data";
import { formatAmount, formatDayTime, humanSize } from "@/lib/case/format";
import { paidAtFromReceipt } from "@/lib/case/paidAt";
import { iascAllFiled } from "@/lib/case/due";
import { compressImage, TOO_LARGE_MESSAGE } from "@/lib/images/compress";
import { indiaPlaybook } from "@/lib/playbooks/in";
import { indonesiaPlaybook } from "@/lib/playbooks/id";
import { fillSeal as fillSealText, renderPlaybook } from "@/lib/playbooks/render";
import type { RenderedPlaybook } from "@/lib/playbooks/types";
import type { ReviewField } from "@/lib/review/buildFields";
import { applyEdit, buildBeats, choiceWording, gapLine, leaveStoryOut, readStory, storyGate, typedSideOf, type ChoiceWording } from "@/lib/review/beats";
import { applyReview, overrideFor, stableKey } from "@/lib/review/model";
import { storyPaidToFlags } from "@/lib/review/storyCheck";
import type { ScamType } from "@/lib/ai/schema";
import { parseInput } from "@/components/review/FieldEdit";
import { StoryCard } from "@/components/review/StoryCard";
import { useReviewInputs, useReviewState } from "@/components/review/useReview";
import type { LocalCase, LocalFile } from "@/lib/store/db";
import { CaseFrame, type CaseUpdate } from "@/components/case/CaseFrame";
import { EvidenceRail } from "@/components/case/EvidenceRail";
import { CallCard } from "@/components/case/CallCard";
import { IascPanel } from "@/components/case/IascCard";
import { DueList } from "@/components/case/DueRow";
import { FormSteps, Letter, titleParts } from "@/components/case/FormSteps";
import { DataError, Notice, Skeleton, StepEmpty, StepHeader, useCaseData } from "@/components/case/step";
import { Button, buttonClass } from "@/ui/Button";
import { ButtonAnchor, ButtonLink } from "@/ui/ButtonLink";
import { STICKY_BAR } from "@/ui/client";
import { cn } from "@/ui/cn";

const p = t.report;

export function ReportScreen({ id }: { id: string }) {
  return <CaseFrame id={id}>{(c, update) => <Report c={c} update={update} />}</CaseFrame>;
}

function Report({ c, update }: { c: LocalCase; update: CaseUpdate }) {
  const d = useCaseData(c.id);
  const ready = c.status === "report" || c.status === "sealed";
  return (
    <>
      <StepHeader c={c} at="report" title={p.title} lead={p.lead} />
      <EvidenceRail c={c} data={d.state === "ready" ? d.data : undefined} />
      {d.state === "loading" && <Skeleton label={p.loading} blocks={["h-80", "h-64", "h-48"]} />}
      {d.state === "error" && <DataError onRetry={d.retry} />}
      {d.state === "ready" &&
        (ready && d.data.fields && d.data.extraction ? (
          <Loaded key={d.version} c={c} update={update} data={d.data} />
        ) : (
          <StepEmpty icon={<ListChecks size={24} aria-hidden="true" />} title={p.empty.title} body={p.empty.body} href={`/case/${c.id}/review`} cta={p.empty.cta} />
        ))}
    </>
  );
}

/** The letters' {{verifyUrl}} / {{sealedAt}}: from the sealed pack, or a plain placeholder before sealing. */
export function fillSeal(text: string, pack: PackRecord | undefined, tz: string): string {
  return fillSealText(text, pack ? { verifyUrl: verifyUrlOf(pack.slug), tsaTime: pack.tsaTime, tsa: pack.tsa } : undefined, tz);
}

/** A value the user typed ("Neither is right") is theirs, not the receipt's or the chat's, used or set aside. */
const CHOICE: Record<ChoiceWording, string> = {
  receipt: p.choiceReceipt,
  chat: p.choiceChat,
  typedOverChat: p.choiceTyped,
  typedOverReceipt: p.choiceTypedReceipt,
  receiptOverTyped: p.choiceReceiptOverTyped,
  chatOverTyped: p.choiceChatOverTyped,
};

/** "You used 49,999 from your receipt. The chat said 50,000." for each mismatch the user settled on the Check step. */
export function choiceLines(fields: ReviewField[], c: LocalCase, edited: ReadonlySet<string>): string[] {
  const show = (f: ReviewField, v: string) => (f.key === "payment.amount" ? formatAmount(v, c.country) : f.key === "payment.time" ? formatDayTime(v, c.tz) : v);
  return fields
    .filter((f) => f.chose && f.sides && f.key.startsWith("payment."))
    .map((f) => {
      const use = f.chose!;
      const other = use === "receipt" ? "chat" : "receipt";
      const tpl = CHOICE[choiceWording(use, typedSideOf(f, edited))];
      return fmt(tpl, { used: show(f, f.sides![use].value), other: show(f, f.sides![other].value) });
    });
}

function Loaded({ c, update, data }: { c: LocalCase; update: CaseUpdate; data: CaseData }) {
  const router = useRouter();
  const inputs = useReviewInputs(c, data);
  const review = useReviewState(c.id, data.review, inputs);
  const [fields, setFields] = useState<ReviewField[]>(data.fields!);
  // the story card writes the same review answers the Check step does, and the fields the report reads
  const commitStory = (next: typeof review.state) => {
    if (!inputs) return;
    setFields(applyReview(inputs, next).fields);
    void review.commit(next);
  };
  const editText = (f: ReviewField, raw: string): string | null => {
    if (!inputs) return null;
    const [value, err] = parseInput(f, raw, c.country, c.tz);
    if (err !== null) return err;
    const view = applyReview(inputs, review.state);
    const o = overrideFor(f, value, view);
    if (!o) return null;
    if (o.t === "scamType") o.value = value as ScamType;
    commitStory(applyEdit(review.state, o, stableKey(f, view)));
    return null;
  };
  const meta = useMemo(() => caseMetaOf(c, data.extraction, data.map, data.chat), [c, data.extraction, data.map, data.chat]);
  const rendered = useMemo(() => renderPlaybook(c.country === "in" ? indiaPlaybook : indonesiaPlaybook, fields, meta), [c.country, fields, meta]);
  const story = storyGate(c.country === "in" ? indiaPlaybook : indonesiaPlaybook, fields);
  const edited = useMemo(() => (inputs ? applyReview(inputs, review.state).edited : new Set<string>()), [inputs, review.state]);
  const choices = choiceLines(fields, c, edited);
  // a settled value the receipt does not show stays visible here too (UI gate 2, M15)
  const gaps = useMemo(
    () => (inputs ? buildBeats(inputs, review.state).mismatches.filter((m) => m.differs).map((m) => gapLine(m, c.country, c.tz)) : []),
    [inputs, review.state, c.country, c.tz],
  );
  const pack = currentPack(data);
  const sealedCurrent = c.status === "sealed" && !!pack;
  // the country's first-hour action, until the user says it is done (U6 item 3): India's 1930 call, Indonesia's IASC
  // report (every form filed). On a phone it is the sticky bar's one action until then, and Seal waits in the page: the
  // call or the report can still stop the money, the seal can wait an hour, and two filled buttons would compete.
  const urgent = c.country === "in" ? (c.calledAt ? null : "call") : iascAllFiled(c.iascFiled, rendered.forms.length) ? null : "iasc";
  // phones: while a letter fills the screen its own Copy and Download are the sticky action, so the page's bar steps
  // aside (taste-8 ruling 12: the sticky action follows what is on screen, never "Call 1930" over the bank letter)
  const letterOnScreen = useLetterOnScreen();
  // the story or a detail changed after sealing: offer the next version (the sealed one stays valid)
  const changed = sealedCurrent && fieldsChangedSince(pack!, fields);
  // the story and the timeline come from the chat: when the user kept the receipt's differing amount, say so next to them
  const differing = fields.find((f) => f.key === "payment.amount" && f.chose === "receipt" && f.sides);
  const amountNote = differing
    ? fmt(typedSideOf(differing, edited) === "receipt" ? p.story.amountNoteTyped : p.story.amountNote, {
        chat: formatAmount(differing.sides!.chat.value, c.country),
        used: formatAmount(differing.sides!.receipt.value, c.country),
      })
    : null;
  // the story says the money went somewhere no confirmed receipt shows: said next to it, by code (U8 item 2)
  const paidTo = useMemo(() => (inputs ? storyPaidToFlags(inputs, review.state, fields) : []), [inputs, review.state, fields]);

  // "Paid at" follows the confirmed receipt time when the user did not give one (not sure, or left the default "now")
  useEffect(() => {
    const at = paidAtFromReceipt(c, fields);
    if (at) void update({ ...c, scamAt: at, scamAtSource: "receipt" }).catch(() => {});
  }, [c, fields, update]);

  return (
    <>
      {rendered.callCard && <CallCard card={rendered.callCard} c={c} update={update} />}
      {/* Indonesia's first-hour action, at parity with India's call card (UI gate 2, M14) */}
      {c.country === "id" && <IascPanel c={c} update={update} forms={rendered.forms.length} phoneBar={urgent === "iasc"} website={false} />}

      {inputs && (
        <StoryCard
          fields={fields}
          country={c.country}
          rules={inputs.x.provider === "rules"}
          pending={story.pending}
          amountNote={amountNote}
          paidTo={paidTo}
          onRead={() => commitStory(readStory(review.state, applyReview(inputs, review.state), { rules: inputs.x.provider === "rules" }))}
          onLeaveOut={() => commitStory(leaveStoryOut(review.state, applyReview(inputs, review.state)))}
          onEdit={editText}
        />
      )}
      {review.saveError && (
        <Notice tone="mismatch" alert>
          {t.step.saveError}
        </Notice>
      )}

      {choices.length > 0 && (
        <Notice tone="info">
          <p className="font-medium">{p.choices}</p>
          <ul className="mt-1 flex flex-col gap-0.5">
            {choices.map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
          {gaps.map((g) => (
            <p key={g} data-receipt-gap className="mt-1.5 font-medium">
              {g}
            </p>
          ))}
        </Notice>
      )}

      {c.country === "in" ? (
        <IndiaForms rendered={rendered} />
      ) : (
        <IascForms rendered={rendered} fields={fields} data={data} phoneBar={urgent === "iasc"} filed={urgent === null} />
      )}

      {rendered.deadlines.length > 0 && <Deadlines rendered={rendered} tz={c.tz} />}

      {rendered.letters.map((l) => (
        <Letter
          key={l.id}
          id={l.id}
          title={l.title}
          text={fillSeal(l.text, pack, c.tz)}
          note={pack ? p.letter.sealed : p.letter.afterSeal}
          needs={pack ? l.needs : [...l.needs, p.letter.needsSeal]}
          lang={l.lang}
          file={l.id}
          blocked={story.blockedLetters.has(l.id) ? p.story.blocked : undefined}
        />
      ))}

      <section aria-labelledby="seal-title" className="flex flex-col gap-3 border-t border-line pt-6">
        <h2 id="seal-title">{changed ? p.changed.title : sealedCurrent ? t.caseHome.next.sealed.heading : p.primary}</h2>
        <p className="text-ink-2">
          {changed ? fmt(p.changed.body, { v: pack!.version, next: pack!.version + 1 }) : sealedCurrent ? t.caseHome.next.sealed.body : p.primaryNote}
        </p>
        {changed ? (
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            {/* while the phone's sticky bar holds the urgent action, this is secondary there (U6 fix round 1, Minor 1) */}
            <ButtonLink href={`/case/${c.id}/pack?next=1`} size="lg" className={cn("w-full sm:w-auto", urgent && "max-md:hidden")}>
              {fmt(p.changed.cta, { next: pack!.version + 1 })}
            </ButtonLink>
            {urgent && (
              <ButtonLink href={`/case/${c.id}/pack?next=1`} size="lg" variant="secondary" className="w-full md:hidden">
                {fmt(p.changed.cta, { next: pack!.version + 1 })}
                </ButtonLink>
            )}
            <ButtonLink href={`/case/${c.id}/pack`} variant="ghost" className="self-start">
              {t.caseHome.next.sealed.cta}
            </ButtonLink>
          </div>
        ) : sealedCurrent ? (
          <>
            {/* while the phone's sticky bar holds the urgent action, this is secondary there (U6 fix round 1, Minor 1) */}
            <ButtonLink href={`/case/${c.id}/pack`} size="lg" className={cn("w-full sm:w-auto sm:self-start", urgent && "max-md:hidden")}>
              {t.caseHome.next.sealed.cta}
            </ButtonLink>
            {urgent && (
              <ButtonLink href={`/case/${c.id}/pack`} size="lg" variant="secondary" className="w-full md:hidden">
                {t.caseHome.next.sealed.cta}
                </ButtonLink>
            )}
          </>
        ) : (
          // sealing never waits on the story: the seal covers the files, not the prose. Filled for both countries; on
          // phones it lives in the sticky bar below once the urgent action is done, and until then it waits here as a
          // secondary button (the urgent action is the phone's one filled action: U6 item 3)
          <>
            {/* while the call or the IASC report is still to do, that is the one filled action and Seal waits as a
                secondary (taste-7 ruling 6) */}
            <Button size="lg" variant={urgent ? "secondary" : "primary"} className="w-full max-md:hidden sm:w-auto sm:self-start" onClick={() => router.push(`/case/${c.id}/pack`)}>
              {p.primary}
            </Button>
            {urgent && (
              <Button size="lg" variant="secondary" className="w-full md:hidden" onClick={() => router.push(`/case/${c.id}/pack`)}>
                {p.primary}
                </Button>
            )}
          </>
        )}
      </section>

      {urgent === "call" ? (
        <div data-sticky-bar data-urgent="call" hidden={letterOnScreen} className={cn(STICKY_BAR, "md:hidden")}>
          <ButtonAnchor href="tel:1930" size="lg" className="w-full">
            <Phone size={20} aria-hidden="true" />
            {fmt(p.call.cta, { number: rendered.callCard?.number ?? "1930" })}
          </ButtonAnchor>
        </div>
      ) : urgent === "iasc" ? (
        <div data-sticky-bar data-urgent="iasc" hidden={letterOnScreen} className={cn(STICKY_BAR, "md:hidden")}>
          <ButtonAnchor href="https://iasc.ojk.go.id" target="_blank" rel="noopener noreferrer" size="lg" className="w-full">
            {t.caseHome.iasc.cta}
            <ArrowSquareOut size={20} aria-hidden="true" />
            <span className="sr-only">({t.caseHome.iasc.external})</span>
          </ButtonAnchor>
        </div>
      ) : (
        !sealedCurrent && (
          <div data-sticky-bar hidden={letterOnScreen} className={cn(STICKY_BAR, "md:hidden")}>
            <Button size="lg" className="w-full" onClick={() => router.push(`/case/${c.id}/pack`)}>
              {p.primary}
            </Button>
          </div>
        )
      )}
    </>
  );
}

/** A letter's section spans the screen's bottom edge (its own action row is then the sticky one on a phone). */
function useLetterOnScreen() {
  const [on, setOn] = useState(false);
  useEffect(() => {
    const els = [...document.querySelectorAll("[data-letter-section]")];
    if (!els.length || typeof IntersectionObserver === "undefined") return;
    let io: IntersectionObserver | undefined;
    // the bottom band the page's bar takes (88 px): a letter in it has its own action row pinned there, so the page's
    // bar steps aside; once the letter's end rises above the band its row is above the bar, so the two never overlap
    // (R4 re-review; R5 review M7: a 1 % band let the bar return over the letter's row for a short scroll)
    const build = () => {
      io?.disconnect();
      const seen = new Set<Element>();
      io = new IntersectionObserver(
        (es) => {
          for (const e of es) {
            if (e.isIntersecting) seen.add(e.target);
            else seen.delete(e.target);
          }
          setOn(seen.size > 0);
        },
        { rootMargin: `-${Math.max(0, window.innerHeight - BAR_BAND)}px 0px 0px 0px` },
      );
      els.forEach((el) => io!.observe(el));
    };
    build();
    window.addEventListener("resize", build);
    return () => {
      window.removeEventListener("resize", build);
      io?.disconnect();
    };
    // built once (R4 re-review), again only when the window resizes: the letters are on the page from the first render
  }, []);
  return on;
}
const BAR_BAND = 88;

function External({ href, children }: { href: string; children: string }) {
  return (
    <ButtonAnchor href={href} target="_blank" rel="noopener noreferrer" variant="secondary" className="w-full sm:w-auto sm:self-start">
      {children}
      <ArrowSquareOut size={20} aria-hidden="true" />
      <span className="sr-only">({t.step.external})</span>
    </ButtonAnchor>
  );
}

// The amount choice is said once at the top (the notice) and once next to the story it touches: not again in
// every form and letter (F4 M10).
function IndiaForms({ rendered }: { rendered: RenderedPlaybook }) {
  return (
    <>
      {rendered.forms.map((form) => (
        <section key={form.id} aria-labelledby={`${form.id}-title`} className="flex flex-col gap-4">
          <div className="flex flex-col gap-3">
            <div className="flex flex-col gap-1">
              <h2 id={`${form.id}-title`}>{titleParts(form.title).main}</h2>
              {titleParts(form.title).aside && <p className="text-ink-2">{titleParts(form.title).aside}</p>}
            </div>
            <External href="https://cybercrime.gov.in">{p.portalOpen}</External>
          </div>
          <FormSteps form={form} />
        </section>
      ))}
    </>
  );
}

/** The receipt files behind each per-account form: its account's payments' receipts, else the receipt in the same position. */
function proofsFor(i: number, fields: ReviewField[], files: LocalFile[], order: string[]): LocalFile[] {
  const acc = fields.filter((f) => f.key === "suspect.account")[i];
  const pays = acc?.payIdxs ?? [];
  const ids = fields
    .filter((f) => f.key === "payment.amount" && f.source.kind === "receipt" && f.payIdx !== undefined && pays.includes(f.payIdx))
    .map((f) => (f.source as { fileId: string }).fileId);
  const chosen = ids.length ? [...new Set(ids)] : order[i] ? [order[i]] : [];
  return chosen.map((id) => files.find((f) => f.id === id)).filter((f): f is LocalFile => !!f);
}

function IascForms({
  rendered,
  fields,
  data,
  phoneBar,
  filed,
}: {
  rendered: RenderedPlaybook;
  fields: ReviewField[];
  data: CaseData;
  /** the page's sticky bar holds "Open the IASC website" on phones: no twin in the section's header there */
  phoneBar: boolean;
  /** every form is marked filed: the website drops to a text action, the work is done (R6 review m6) */
  filed: boolean;
}) {
  const accounts = fields.filter((f) => f.key === "suspect.account");
  const banks = fields.filter((f) => f.key === "suspect.bank");
  const order = orderedReceipts(data).map((r) => r.fileId);
  const limit = humanSize(rendered.uploadLimitBytes);
  const many = rendered.forms.length > 1;
  const body = (i: number) => (
    <FormSteps
      form={rendered.forms[i]}
      // the proof files go under the transaction step (the form's step 4)
      extra={(step) =>
        step === 4 ? (
          <Proofs files={proofsFor(i, fields, data.files, order)} limit={rendered.uploadLimitBytes} limitText={limit} />
        ) : null
      }
    />
  );
  return (
    <section aria-labelledby="iasc-forms-title" className="flex flex-col gap-4">
      {/* the website as the filled primary beside the section's heading; the account switcher is the tab row that heads
          the form, nothing between them (taste-10 ruling 5) */}
      <div className="call-head">
        <h2 id="iasc-forms-title">{p.iascTitle}</h2>
        <ButtonAnchor
          href="https://iasc.ojk.go.id"
          target="_blank"
          rel="noopener noreferrer"
          variant={filed ? "ghost" : "primary"}
          size="lg"
          className={cn("w-full sm:w-auto", phoneBar && "max-md:hidden")}
        >
          {t.caseHome.iasc.cta}
          <ArrowSquareOut size={20} aria-hidden="true" />
          <span className="sr-only">({t.step.external})</span>
        </ButtonAnchor>
      </div>
      {many ? (
        <Tabs.Root defaultValue="0" className="flex flex-col">
          {/* one tab per scammer's account, each a one-line label (taste-9 ruling 8); the list's name says they are the
              scammer's accounts, and each tab's hidden "Form n, " which form it is */}
          <Tabs.List aria-label={p.tabs} className="form-tabs">
            {rendered.forms.map((f, i) => {
              const acc = accounts[i]?.value.replace(/\D/g, "");
              return (
                <Tabs.Trigger key={f.id} value={String(i)}>
                  <span className="sr-only">{fmt(p.tab, { n: i + 1 })}, </span>
                  {acc ? fmt(p.tabAccount, { bank: banks[i]?.value ? `${banks[i].value} ` : "", last: acc.slice(-4) }) : fmt(p.tab, { n: i + 1 })}
                </Tabs.Trigger>
              );
            })}
          </Tabs.List>
          {rendered.forms.map((f, i) => (
            <Tabs.Content key={f.id} value={String(i)} className="flex flex-col gap-4 pt-5">
              {body(i)}
            </Tabs.Content>
          ))}
        </Tabs.Root>
      ) : (
        rendered.forms.length === 1 && body(0)
      )}
    </section>
  );
}

type Compressed = { state: "working" } | { state: "done"; url: string; size: number; already: boolean } | { state: "error"; message: string };

function Proofs({ files, limit, limitText }: { files: LocalFile[]; limit: number; limitText: string }) {
  return (
    <div className="flex flex-col gap-3 pt-2">
      <div className="flex flex-col gap-1">
        <h4 className="font-semibold text-ink">{p.proof.title}</h4>
        <p className="text-small text-ink-2">
          {p.proof.lead} {fmt(p.proof.body, { limit: limitText })}
        </p>
      </div>
      {files.length === 0 ? (
        <p className="flex items-start gap-2 text-small font-medium text-needs">
          <WarningOctagon size={20} aria-hidden="true" className="mt-px shrink-0" />
          {p.proof.none}
        </p>
      ) : (
        files.map((f, i) => <Proof key={f.id} f={f} n={i + 1} limit={limit} limitText={limitText} />)
      )}
    </div>
  );
}

function Proof({ f, n, limit, limitText }: { f: LocalFile; n: number; limit: number; limitText: string }) {
  const [s, setS] = useState<Compressed>({ state: "working" });
  useEffect(() => {
    let live = true;
    let url: string | undefined;
    compressImage(f.blob, limit).then(
      (b) => {
        url = URL.createObjectURL(b);
        if (live) setS({ state: "done", url, size: b.size, already: f.size <= limit && b.size >= f.size });
      },
      (e) => live && setS({ state: "error", message: e instanceof Error && e.message === TOO_LARGE_MESSAGE ? `${TOO_LARGE_MESSAGE}. ${p.proof.tooLarge}` : p.proof.failed }),
    );
    return () => {
      live = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [f, limit]);
  return (
    <div className="flex flex-col gap-3 border-t border-line pt-3 last:border-b last:pb-3 sm:flex-row sm:items-center">
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="break-all text-small font-medium text-ink">{f.name}</span>
        {s.state === "working" && (
          <span className="flex items-center gap-2 text-small text-ink-2">
            <span aria-hidden="true" className="gh-progress relative h-[3px] w-16 overflow-hidden rounded-full text-brand" />
            {fmt(p.proof.compressing, { limit: limitText })}
          </span>
        )}
        {s.state === "done" && (
          <span className="status self-start text-ok">
            <CheckCircle aria-hidden="true" />
            {s.already ? fmt(p.proof.alreadySmall, { limit: limitText, size: humanSize(s.size) }) : fmt(p.proof.compressed, { size: humanSize(s.size) })}
          </span>
        )}
        {s.state === "error" && (
          <p role="alert" className="flex items-start gap-2 text-small font-medium text-red">
            <WarningOctagon size={20} aria-hidden="true" className="mt-px shrink-0" />
            {s.message}
          </p>
        )}
      </div>
      {s.state === "done" && (
        <a
          href={s.url}
          download={`bukti-transfer-${n}.jpg`}
          className={buttonClass({ variant: "secondary", size: "sm" })}
        >
          <DownloadSimple size={20} aria-hidden="true" />
          {p.proof.download}
        </a>
      )}
    </div>
  );
}

function Deadlines({ rendered, tz }: { rendered: RenderedPlaybook; tz: string }) {
  return (
    <section aria-labelledby="deadlines-title" className="flex flex-col gap-3">
      <h2 id="deadlines-title">{p.deadlines}</h2>
      <DueList deadlines={rendered.deadlines} tz={tz} />
    </section>
  );
}

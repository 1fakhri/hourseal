"use client";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import * as Tabs from "@radix-ui/react-tabs";
import { fmt, t } from "@/i18n";
import { caseMetaOf, currentPack, fieldsChangedSince, orderedReceipts, verifyUrlOf, type CaseData, type PackRecord } from "@/lib/case/data";
import { formatAmount, formatDay, formatDayTime, humanSize } from "@/lib/case/format";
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
import { CaseFrame, type CaseUpdate, useCaseId } from "@/components/case/CaseFrame";
import { CaseAside, CaseBar } from "@/components/case/CaseChrome";
import { ActionBar } from "@/components/case/ActionBar";
import { CaseFile } from "@/components/case/CaseFile";
import { CallCard } from "@/components/case/CallCard";
import { IascFiledToggle } from "@/components/case/IascCard";
import { FormSteps, Letter } from "@/components/case/FormSteps";
import { SectionNav } from "@/components/case/SectionNav";
import { useNow } from "@/components/case/hooks";
import { DataError, leadBold, Notice, Skeleton, StepEmpty, StepHeader, useCaseData } from "@/components/case/step";
import { Button, buttonClass } from "@/ui/Button";
import { ButtonAnchor, ButtonLink } from "@/ui/ButtonLink";
import { cn } from "@/ui/cn";
import { Icon } from "@/ui/Icon";
import { iascCaseFileRows, reportDueRows } from "./dueRows";

const p = t.report;
const IASC_URL = "https://iasc.ojk.go.id";

/** This step's page (page.tsx): the case from the URL, on the client (useCaseId). */
export function ReportRoute() {
  return <ReportScreen id={useCaseId()} />;
}

export function ReportScreen({ id }: { id: string }) {
  return <CaseFrame id={id}>{(c, update) => <Report c={c} update={update} />}</CaseFrame>;
}

/**
 * The report (report-in.html, report-id.html): India's "Your report" (the 1930 script, the portal's answers, the bank
 * letter), Indonesia's "Report to IASC" (one form per scammer's account, the Kronologi). The way back to the case home
 * is the action bar's Back, on every state of the screen.
 */
function Report({ c, update }: { c: LocalCase; update: CaseUpdate }) {
  const d = useCaseData(c.id);
  const ready = c.status === "report" || c.status === "sealed";
  const loaded = d.state === "ready" && ready && !!d.data.fields && !!d.data.extraction;
  return (
    <>
      <StepHeader title={c.country === "id" ? p.iascTitle : p.title} lead={c.country === "id" ? p.leadId : p.lead} />
      {d.state === "loading" && <Skeleton label={p.loading} blocks={["h-80", "h-64", "h-48"]} />}
      {d.state === "error" && <DataError onRetry={d.retry} />}
      {d.state === "ready" &&
        (loaded ? (
          <Loaded key={d.version} c={c} update={update} data={d.data} />
        ) : (
          <StepEmpty title={p.empty.title} body={p.empty.body} href={`/case/${c.id}/review`} cta={p.empty.cta} />
        ))}
      {!loaded && (
        <CaseBar>
          <ActionBar back={{ label: t.shell.back, href: `/case/${c.id}` }} primary={null} />
        </CaseBar>
      )}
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
  const now = useNow(60_000);
  const inputs = useReviewInputs(c, data);
  const review = useReviewState(c.id, data.review, inputs);
  const [fields, setFields] = useState<ReviewField[]>(data.fields!);
  // the IASC form on screen (its tab), for the action bar's "Form 1 of 2"
  const [form, setForm] = useState("0");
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
  // report (every form filed). On a phone it holds the action bar until then, and Seal waits in the page (ruling R5):
  // the call or the report can still stop the money, the seal can wait an hour, and two filled buttons would compete.
  const urgent = c.country === "in" ? (c.calledAt ? null : "call") : iascAllFiled(c.iascFiled, rendered.forms.length) ? null : "iasc";
  // phones: while a letter fills the screen its own Copy and Download are the sticky action, so the bar steps aside
  // (taste-8 ruling 12: the sticky action follows what is on screen, never "Call 1930" over the bank letter)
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

  // the seal action, the same words in the bar (the primary) and, on a phone while the urgent action holds the bar, in
  // the page as a secondary
  const sealCta = (variant: "primary" | "line", className?: string) =>
    changed ? (
      <ButtonLink href={`/case/${c.id}/pack?next=1`} variant={variant} className={className}>
        {fmt(p.changed.cta, { next: pack!.version + 1 })}
      </ButtonLink>
    ) : sealedCurrent ? (
      <ButtonLink href={`/case/${c.id}/pack`} variant={variant} className={className}>
        {t.caseHome.next.sealed.cta}
      </ButtonLink>
    ) : (
      // sealing never waits on the story: the seal covers the files, not the prose
      <Button variant={variant} className={className} onClick={() => router.push(`/case/${c.id}/pack`)}>
        {p.primary}
      </Button>
    );
  const urgentCta =
    urgent === "call" ? (
      <ButtonAnchor href="tel:1930" className="md:hidden">
        <Icon name="phone" />
        {fmt(p.call.cta, { number: rendered.callCard?.number ?? "1930" })}
      </ButtonAnchor>
    ) : urgent === "iasc" ? (
      <ButtonAnchor href={IASC_URL} target="_blank" rel="noopener noreferrer" className="md:hidden">
        {t.caseHome.iasc.cta}
        <Icon name="external" size={16} />
        <span className="sr-only">({t.caseHome.iasc.external})</span>
      </ButtonAnchor>
    ) : null;
  const many = rendered.forms.length > 1;
  const count = changed
    ? p.changed.title
    : sealedCurrent
      ? t.caseHome.next.sealed.heading
      : c.country === "id" && many
        ? fmt(p.formOf, { n: Number(form) + 1, total: rendered.forms.length })
        : p.sealCount;

  const bankDue = rendered.deadlines.find((x) => x.id === "bank-3wd");
  const bank = fields.find((f) => f.key === "victim.bank" && f.value.trim())?.value.trim();
  const letters = rendered.letters.map((l, i) => (
    <Letter
      key={l.id}
      id={l.id}
      title={l.title}
      // the bank letter's block says what to do and by when (report-in.html Step 3)
      heading={l.id === "bank-letter" && bankDue ? fmt(t.due.bank, { when: formatDay(bankDue.due, c.tz) }) : undefined}
      step={c.country === "in" ? 3 + i : undefined}
      anchor={i === 0 ? "letter" : undefined}
      text={fillSeal(l.text, pack, c.tz)}
      note={pack ? p.letter.sealed : p.letter.afterSeal}
      needs={pack ? l.needs : [...l.needs, p.letter.needsSeal]}
      lang={l.lang}
      file={l.id}
      blocked={story.blockedLetters.has(l.id) ? p.story.blocked : undefined}
    />
  ));

  return (
    <div className="report">
      {c.country === "id" && (
        // on a phone, while the bar holds the website, the row steps aside whole: no empty gap under the intro
        <div className={cn("iasc-site", urgent === "iasc" && "max-md:hidden")}>
          {/* a line action: Seal is the bar's one primary; on a phone the bar holds the website until every form is filed */}
          <ButtonAnchor href={IASC_URL} target="_blank" rel="noopener noreferrer" variant="line" className={cn(urgent === "iasc" && "max-md:hidden")}>
            {t.caseHome.iasc.cta}
            <Icon name="external" size={16} />
            <span className="sr-only">({t.step.external})</span>
          </ButtonAnchor>
          <span aria-hidden="true" className={cn("small", urgent === "iasc" && "max-md:hidden")}>
            {p.opensNewTab}
          </span>
        </div>
      )}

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
          <p className="font-medium text-ink">{p.choices}</p>
          <ul className="mt-1 flex flex-col gap-0.5">
            {choices.map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
          {gaps.map((g) => (
            <p key={g} data-receipt-gap className="mt-1.5 font-medium text-ink">
              {g}
            </p>
          ))}
        </Notice>
      )}
      {/* after sealing: what the seal is now, and the way to the sealed pack (the bar's primary is the next version once
          the report changed, so the pack keeps its own link here) */}
      {changed ? (
        <Notice
          tone="check"
          className="seal-state"
          action={
            <ButtonLink href={`/case/${c.id}/pack`} variant="text">
              {t.caseHome.next.sealed.cta}
            </ButtonLink>
          }
        >
          <p className="font-semibold text-ink">{p.changed.title}</p>
          <p>{fmt(p.changed.body, { v: pack!.version, next: pack!.version + 1 })}</p>
        </Notice>
      ) : (
        sealedCurrent && (
          <Notice tone="info" className="seal-state">
            <p className="font-semibold text-ink">{t.caseHome.next.sealed.heading}</p>
            <p>{t.caseHome.next.sealed.body}</p>
          </Notice>
        )
      )}

      {c.country === "in" ? (
        <>
          <SectionNav
            items={[
              ...(rendered.callCard ? [{ id: "call", label: p.nav.call }] : []),
              { id: "portal", label: p.nav.portal },
              ...(rendered.letters.length ? [{ id: "letter", label: p.nav.letter }] : []),
            ]}
          />
          {rendered.callCard && <CallCard card={rendered.callCard} c={c} update={update} step={1} />}
          <IndiaForms rendered={rendered} step={2} />
          {letters}
        </>
      ) : (
        <>
          <IascForms rendered={rendered} fields={fields} data={data} c={c} update={update} form={form} onForm={setForm} />
          {letters}
        </>
      )}

      {/* a phone, while the urgent action holds the bar: Seal waits here, a secondary (U6 item 3) */}
      {urgent && <div className="phone-seal md:hidden">{sealCta("line")}</div>}

      <CaseAside>
        {c.country === "in" ? (
          <CaseFile title={p.deadlines} note={p.due.note} rows={reportDueRows(c, rendered.deadlines, { now, bank, sealed: sealedCurrent ? pack!.version : undefined })} />
        ) : (
          <CaseFile title={t.shell.caseFile.title} note={t.shell.caseFile.source.confirmed} rows={iascCaseFileRows(c, fields, rendered.forms.length)} />
        )}
      </CaseAside>
      <CaseBar>
        <ActionBar
          back={{ label: t.shell.back, href: `/case/${c.id}` }}
          count={count}
          phoneHidden={letterOnScreen}
          // a sample case: the phone's "Call 1930" (or IASC) in the bar says plainly it is a sample (SampleCall's words)
          phoneNote={urgent && c.isDemo ? leadBold(t.shell.sampleCall[c.country]) : undefined}
          primary={
            <>
              {sealCta("primary", urgent ? "max-md:hidden" : undefined)}
              {urgentCta}
            </>
          }
        />
      </CaseBar>
    </div>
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

/** A block's head (report-in.html): "Step n" over the heading, an action at its right. */
function BlockHead({ id, step, title, children }: { id: string; step?: number; title: string; children?: ReactNode }) {
  return (
    <div className="block-head">
      <div>
        {step !== undefined && <p className="label">{fmt(p.stepN, { n: step })}</p>}
        <h2 id={id} className="app-h2">
          {title}
        </h2>
      </div>
      {children}
    </div>
  );
}

// The amount choice is said once at the top (the notice) and once next to the story it touches: not again in
// every form and letter (F4 M10).
function IndiaForms({ rendered, step }: { rendered: RenderedPlaybook; step: number }) {
  return (
    <>
      {rendered.forms.map((form, i) => (
        <section key={form.id} id={i === 0 ? "portal" : undefined} aria-labelledby={`${form.id}-title`} className="hs-block">
          <BlockHead id={`${form.id}-title`} step={step + i} title={p.portalTitle}>
            <ButtonAnchor href="https://cybercrime.gov.in" target="_blank" rel="noopener noreferrer" variant="line" size="sm">
              {p.portalOpen}
              <Icon name="external" size={16} />
              <span className="sr-only">({t.step.external})</span>
            </ButtonAnchor>
          </BlockHead>
          <FormSteps form={form} numbered={false} />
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

/**
 * Indonesia (report-id.html): one IASC form per scammer's account, as tabs ("Form 1, BRI account 4105") over the form's
 * steps; the transfer proof under step 4, and "I've filed form n" under each form. `form`: the tab on screen.
 */
function IascForms({
  rendered,
  fields,
  data,
  c,
  update,
  form,
  onForm,
}: {
  rendered: RenderedPlaybook;
  fields: ReviewField[];
  data: CaseData;
  c: LocalCase;
  update: CaseUpdate;
  form: string;
  onForm: (v: string) => void;
}) {
  const accounts = fields.filter((f) => f.key === "suspect.account");
  const banks = fields.filter((f) => f.key === "suspect.bank");
  const order = orderedReceipts(data).map((r) => r.fileId);
  const limit = humanSize(rendered.uploadLimitBytes);
  const total = rendered.forms.length;
  const body = (i: number) => (
    <>
      <FormSteps
        form={rendered.forms[i]}
        // the proof files go under the transaction step (the form's step 4)
        extra={(step) => (step === 4 ? <Proofs files={proofsFor(i, fields, data.files, order)} limit={rendered.uploadLimitBytes} limitText={limit} /> : null)}
      />
      <IascFiledToggle c={c} update={update} n={i + 1} forms={total} />
    </>
  );
  return (
    <section aria-labelledby="iasc-forms-title" className="iasc-forms">
      {/* the forms part's heading, for the outline only (report-id.html draws none: the tabs say it) */}
      <h2 id="iasc-forms-title" className="sr-only">
        {p.tabs}
      </h2>
      {total > 1 ? (
        <Tabs.Root value={form} onValueChange={onForm}>
          {/* one tab per scammer's account, each a one-line label: which form, and the scammer's account it is for */}
          <Tabs.List aria-label={p.tabs} className="tabs">
            {rendered.forms.map((f, i) => {
              const acc = accounts[i]?.value.replace(/\D/g, "");
              const tab = fmt(p.tab, { n: i + 1 });
              return (
                <Tabs.Trigger key={f.id} value={String(i)}>
                  {acc ? `${tab}, ${fmt(p.tabAccount, { bank: banks[i]?.value ? `${banks[i].value} ` : "", last: acc.slice(-4) })}` : tab}
                </Tabs.Trigger>
              );
            })}
          </Tabs.List>
          {rendered.forms.map((f, i) => (
            <Tabs.Content key={f.id} value={String(i)} className="iasc-panel">
              {body(i)}
            </Tabs.Content>
          ))}
        </Tabs.Root>
      ) : (
        total === 1 && <div className="iasc-panel">{body(0)}</div>
      )}
    </section>
  );
}

type Compressed = { state: "working" } | { state: "done"; url: string; size: number; already: boolean } | { state: "error"; message: string };

/** "Bukti Transfer": each receipt behind the form, made smaller than IASC's limit on this phone, to download. */
function Proofs({ files, limit, limitText }: { files: LocalFile[]; limit: number; limitText: string }) {
  return (
    <div className="proofs">
      <p className="proofs-h">
        <b>{p.proof.title}</b> {p.proof.lead} {fmt(p.proof.body, { limit: limitText })}
      </p>
      {files.length === 0 ? (
        <p className="needs">
          <Icon name="alert" size={16} />
          <span>{p.proof.none}</span>
        </p>
      ) : (
        <ul className="proof-list">
          {files.map((f, i) => (
            <Proof key={f.id} f={f} n={i + 1} limit={limit} limitText={limitText} />
          ))}
        </ul>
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
    <li>
      <div className="min-w-0">
        <span className="proof-name">{f.name}</span>
        {s.state === "working" && (
          <span className="proof-st">
            <span aria-hidden="true" className="gh-progress relative h-[3px] w-16 overflow-hidden rounded-full text-ink" />
            {fmt(p.proof.compressing, { limit: limitText })}
          </span>
        )}
        {s.state === "done" && (
          <span className="proof-st">
            <Icon name="check" size={16} />
            {s.already ? fmt(p.proof.alreadySmall, { limit: limitText, size: humanSize(s.size) }) : fmt(p.proof.compressed, { size: humanSize(s.size) })}
          </span>
        )}
        {s.state === "error" && (
          <p role="alert" className="field-error">
            <Icon name="alert" size={16} />
            {s.message}
          </p>
        )}
      </div>
      {s.state === "done" && (
        <a href={s.url} download={`bukti-transfer-${n}.jpg`} className={buttonClass({ variant: "line", size: "sm" })}>
          <Icon name="download" size={16} />
          {p.proof.download}
        </a>
      )}
    </li>
  );
}

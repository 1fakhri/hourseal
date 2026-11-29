"use client";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import * as Tabs from "@radix-ui/react-tabs";
import { ArrowRight, ArrowSquareOut, Clock, DownloadSimple, Image as ImageIcon, ListChecks, SealCheck, WarningOctagon } from "@phosphor-icons/react/dist/ssr";
import { fmt, t } from "@/i18n";
import { caseMetaOf, currentPack, orderedReceipts, verifyUrlOf, type CaseData, type PackRecord } from "@/lib/case/data";
import { formatAmount, formatWhen, humanSize } from "@/lib/case/format";
import { timeLeft } from "@/lib/case/due";
import { compressImage, TOO_LARGE_MESSAGE } from "@/lib/images/compress";
import { indiaPlaybook } from "@/lib/playbooks/in";
import { indonesiaPlaybook } from "@/lib/playbooks/id";
import { renderPlaybook } from "@/lib/playbooks/render";
import type { RenderedPlaybook } from "@/lib/playbooks/types";
import type { ReviewField } from "@/lib/review/buildFields";
import type { LocalCase, LocalFile } from "@/lib/store/db";
import { formatUtc } from "@/lib/verify/match";
import { CaseFrame, type CaseUpdate } from "@/components/case/CaseFrame";
import { CallCard } from "@/components/case/CallCard";
import { FormSteps, Letter } from "@/components/case/FormSteps";
import { useNow } from "@/components/case/hooks";
import { DataError, Notice, Skeleton, StepEmpty, StepHeader, useCaseData } from "@/components/case/step";
import { Button } from "@/ui/Button";
import { ButtonAnchor, ButtonLink } from "@/ui/ButtonLink";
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
      <StepHeader c={c} title={p.title} lead={p.lead} />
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
  const url = pack ? verifyUrlOf(pack.slug) : p.letter.link;
  const at = pack ? `${formatWhen(pack.tsaTime, tz)} (${formatUtc(pack.tsaTime)}) by ${pack.tsa}` : p.letter.time;
  return text.replaceAll("{{verifyUrl}}", url).replaceAll("{{sealedAt}}", at);
}

function Loaded({ c, update, data }: { c: LocalCase; update: CaseUpdate; data: CaseData }) {
  const router = useRouter();
  const fields = data.fields!;
  const meta = useMemo(() => caseMetaOf(c, data.extraction, data.map), [c, data.extraction, data.map]);
  const rendered = useMemo(() => renderPlaybook(c.country === "in" ? indiaPlaybook : indonesiaPlaybook, fields, meta), [c.country, fields, meta]);
  const pack = currentPack(data);
  const sealedCurrent = c.status === "sealed" && !!pack;
  const callPending = c.country === "in" && !c.calledAt;
  // the story and the timeline come from the chat: when the receipt's amount differs, say so next to them
  const differing = fields.find((f) => f.key === "payment.amount" && f.status === "mismatch" && f.source.kind === "receipt");
  const amountNote = differing ? fmt(t.review.amountNoteReport, { amount: formatAmount(differing.value, c.country) }) : null;

  return (
    <>
      {rendered.callCard && <CallCard card={rendered.callCard} c={c} update={update} />}

      {c.country === "in" ? (
        <IndiaForms rendered={rendered} amountNote={amountNote} />
      ) : (
        <IascForms rendered={rendered} fields={fields} data={data} amountNote={amountNote} />
      )}

      {rendered.deadlines.length > 0 && <Deadlines rendered={rendered} tz={c.tz} />}

      {rendered.letters.map((l) => (
        <Letter
          key={l.id}
          id={l.id}
          title={l.title}
          text={fillSeal(l.text, pack, c.tz)}
          note={(pack ? p.letter.sealed : p.letter.afterSeal) + (amountNote ? ` ${amountNote}` : "")}
          file={`${l.id}.txt`}
        />
      ))}

      <section aria-labelledby="seal-title" className="flex flex-col gap-3 rounded-panel border border-line bg-surface p-5 md:p-6">
        <h2 id="seal-title" className="flex items-center gap-2">
          <SealCheck size={24} aria-hidden="true" className="text-accent-ink" />
          {sealedCurrent ? t.caseHome.next.sealed.heading : p.primary}
        </h2>
        <p className="text-small text-ink-secondary">{sealedCurrent ? t.caseHome.next.sealed.body : p.primaryNote}</p>
        {sealedCurrent ? (
          <ButtonLink href={`/case/${c.id}/pack`} size="lg" className="w-full sm:w-auto sm:self-start">
            {t.caseHome.next.sealed.cta}
            <ArrowRight size={20} aria-hidden="true" />
          </ButtonLink>
        ) : (
          <Button size="lg" variant={callPending ? "secondary" : "primary"} className="w-full sm:w-auto sm:self-start" onClick={() => router.push(`/case/${c.id}/pack`)}>
            {p.primary}
            <ArrowRight size={20} aria-hidden="true" />
          </Button>
        )}
      </section>
    </>
  );
}

function External({ href, children }: { href: string; children: string }) {
  return (
    <ButtonAnchor href={href} target="_blank" rel="noopener noreferrer" variant="secondary" className="w-full sm:w-auto sm:self-start">
      {children}
      <ArrowSquareOut size={20} aria-hidden="true" />
      <span className="sr-only">({t.step.external})</span>
    </ButtonAnchor>
  );
}

function IndiaForms({ rendered, amountNote }: { rendered: RenderedPlaybook; amountNote: string | null }) {
  return (
    <>
      {rendered.forms.map((form) => (
        <section key={form.id} aria-labelledby={`${form.id}-title`} className="flex flex-col gap-4">
          <div className="flex flex-col gap-3">
            <h2 id={`${form.id}-title`}>{form.title}</h2>
            <External href="https://cybercrime.gov.in">{p.portalOpen}</External>
          </div>
          <FormSteps form={form} extra={(title) => (title === "What happened" && amountNote ? <Notice tone="check">{amountNote}</Notice> : null)} />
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

function IascForms({ rendered, fields, data, amountNote }: { rendered: RenderedPlaybook; fields: ReviewField[]; data: CaseData; amountNote: string | null }) {
  const accounts = fields.filter((f) => f.key === "suspect.account");
  const banks = fields.filter((f) => f.key === "suspect.bank");
  const order = orderedReceipts(data).map((r) => r.fileId);
  const limit = humanSize(rendered.uploadLimitBytes);
  const many = rendered.forms.length > 1;
  const body = (i: number) => (
    <FormSteps
      form={rendered.forms[i]}
      extra={(title) =>
        title.startsWith("Step 4") ? (
          <Proofs files={proofsFor(i, fields, data.files, order)} limit={rendered.uploadLimitBytes} limitText={limit} />
        ) : title.startsWith("Step 5") && amountNote ? (
          <Notice tone="check">{amountNote}</Notice>
        ) : null
      }
    />
  );
  return (
    <section aria-labelledby="iasc-forms-title" className="flex flex-col gap-4">
      <div className="flex flex-col gap-3">
        <h2 id="iasc-forms-title">{rendered.channelName}</h2>
        <External href="https://iasc.ojk.go.id">{p.iascOpen}</External>
      </div>
      {many ? (
        <Tabs.Root defaultValue="0" className="flex flex-col gap-5">
          <Tabs.List aria-label={p.tabs} className="flex gap-2 overflow-x-auto rounded-panel border border-line bg-subtle p-1.5">
            {rendered.forms.map((f, i) => {
              const acc = accounts[i]?.value.replace(/\D/g, "");
              return (
                <Tabs.Trigger
                  key={f.id}
                  value={String(i)}
                  className="flex min-h-12 min-w-0 flex-1 flex-col items-start justify-center rounded-control px-3 py-1.5 text-left text-ink-secondary transition-colors duration-150 hover:bg-surface/70 data-[state=active]:bg-surface data-[state=active]:text-ink data-[state=active]:shadow-[0_1px_0_var(--border)]"
                >
                  <span className="text-small font-semibold">{fmt(p.tab, { n: i + 1 })}</span>
                  {acc && (
                    <span className="mono truncate text-caption">
                      {banks[i]?.value ? `${banks[i].value} ` : ""}···{acc.slice(-4)}
                    </span>
                  )}
                </Tabs.Trigger>
              );
            })}
          </Tabs.List>
          {rendered.forms.map((f, i) => (
            <Tabs.Content key={f.id} value={String(i)} className="flex flex-col gap-4 outline-none focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent-ink">
              <h3 className="text-h2 font-semibold">{f.title}</h3>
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
    <div className="flex flex-col gap-3 rounded-panel border border-line bg-surface p-4 md:p-5">
      <div className="flex flex-col gap-1">
        <h4 className="flex items-center gap-2 text-small font-semibold text-ink">
          <ImageIcon size={20} aria-hidden="true" className="text-accent-ink" />
          {p.proof.title}
        </h4>
        <p className="text-small text-ink-secondary">{fmt(p.proof.body, { limit: limitText })}</p>
      </div>
      {files.length === 0 ? (
        <p className="flex items-start gap-2 text-small font-medium text-check">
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
    <div className="flex flex-col gap-3 border-t border-line pt-3 first-of-type:border-0 first-of-type:pt-0 sm:flex-row sm:items-center">
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <span className="break-all text-small font-medium text-ink">{f.name}</span>
        {s.state === "working" && (
          <span className="flex items-center gap-2 text-small text-ink-secondary">
            <span aria-hidden="true" className="gh-progress relative h-[3px] w-16 overflow-hidden rounded-full text-accent-ink/70" />
            {fmt(p.proof.compressing, { limit: limitText })}
          </span>
        )}
        {s.state === "done" && (
          <span className="inline-flex items-center gap-1.5 self-start rounded-full bg-ok-wash px-2.5 py-0.5 text-caption font-semibold text-ok">
            <SealCheck size={16} aria-hidden="true" />
            {s.already ? fmt(p.proof.alreadySmall, { limit: limitText, size: humanSize(s.size) }) : fmt(p.proof.compressed, { size: humanSize(s.size) })}
          </span>
        )}
        {s.state === "error" && (
          <p role="alert" className="flex items-start gap-2 text-small font-medium text-mismatch">
            <WarningOctagon size={20} aria-hidden="true" className="mt-px shrink-0" />
            {s.message}
          </p>
        )}
      </div>
      {s.state === "done" && (
        <a
          href={s.url}
          download={`bukti-transfer-${n}.jpg`}
          className="inline-flex min-h-12 items-center justify-center gap-2 rounded-control border border-line bg-surface px-4 text-small font-medium text-accent-ink transition-colors duration-150 hover:bg-accent-wash active:scale-[0.98]"
        >
          <DownloadSimple size={20} aria-hidden="true" />
          {p.proof.download}
        </a>
      )}
    </div>
  );
}

function Deadlines({ rendered, tz }: { rendered: RenderedPlaybook; tz: string }) {
  const now = useNow(60_000);
  return (
    <section aria-labelledby="deadlines-title" className="flex flex-col gap-3">
      <h2 id="deadlines-title">{p.deadlines}</h2>
      <ul className="flex flex-col divide-y divide-line rounded-panel border border-line bg-surface">
        {rendered.deadlines.map((d) => {
          const left = now ? Date.parse(d.due) - now : 1;
          const over = left <= 0;
          return (
            <li key={d.id} className={cn("flex items-start gap-3 px-4 py-3.5 md:px-5", over && "bg-mismatch-wash")}>
              {over ? (
                <WarningOctagon size={20} aria-hidden="true" className="mt-0.5 shrink-0 text-mismatch" />
              ) : (
                <Clock size={20} aria-hidden="true" className="mt-0.5 shrink-0 text-accent-ink" />
              )}
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="text-small text-ink">{d.label}</span>
                <span className="text-small text-ink-secondary">
                  <span className="mono">{fmt(p.by, { time: formatWhen(d.due, tz) })}</span>
                  {now > 0 && <span className={cn("ml-2 font-medium", over ? "text-mismatch" : "text-ink")}>{over ? p.overdue : timeLeft(left)}</span>}
                </span>
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}


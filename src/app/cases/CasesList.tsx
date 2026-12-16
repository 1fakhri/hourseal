"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import * as Dialog from "@radix-ui/react-dialog";
import { fmt, t } from "@/i18n";
import { formatCaseTime } from "@/lib/case/clock";
import { caseDeadlines, iascFormCount } from "@/lib/case/due";
import { caseSummary, type CaseSummary } from "@/lib/case/summary";
import type { ReceiptSlot } from "@/lib/case/data";
import type { ReviewField } from "@/lib/review/buildFields";
import { deleteCase, getJson, listCases, type LocalCase } from "@/lib/store/db";
import { AppShell, PageLine } from "@/components/app/AppShell";
import { AppTopBar } from "@/components/app/AppTopBar";
import { SiteFooter } from "@/components/shell/SiteFooter";
import { forgetCase, useNow } from "@/components/case/hooks";
import { dueText } from "@/components/case/DueRow";
import { forgetCaseData } from "@/components/case/step";
import { fmtNodes } from "@/ui/fmtNodes";
import { Button } from "@/ui/Button";
import { ButtonLink } from "@/ui/ButtonLink";
import { Icon, type IconName } from "@/ui/Icon";
import { cn } from "@/ui/cn";

const m = t.cases;
const NONE: LocalCase[] = [];

type State = { state: "loading" } | { state: "error" } | { state: "ready"; cases: LocalCase[] };
type Summary = CaseSummary & { iascForms?: number };

/**
 * My cases (build/mockups-v3 cases.html) on the app shell: "Open a new case" in the top bar, the sections in the rail,
 * then the cases on this device. From 1181 px a table (case, opened, status, amount, Open case and Delete); below that a
 * stacked list with the same facts, since the table needs the full column. Delete asks first, in a flat dialog.
 */
export function CasesList() {
  const [s, setS] = useState<State>({ state: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [pending, setPending] = useState<LocalCase | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteFailed, setDeleteFailed] = useState(false);
  const [notice, setNotice] = useState("");
  const headingRef = useRef<HTMLHeadingElement>(null);
  const justDeleted = useRef(false);
  const now = useNow(60_000);

  useEffect(() => {
    let live = true;
    listCases().then(
      (cases) => live && setS({ state: "ready", cases }),
      () => live && setS({ state: "error" }),
    );
    return () => {
      live = false;
    };
  }, [attempt]);

  async function confirmDelete() {
    if (!pending) return;
    setDeleting(true);
    setDeleteFailed(false);
    try {
      await deleteCase(pending.id);
      forgetCase(pending.id);
      forgetCaseData(pending.id);
      setS((x) => (x.state === "ready" ? { state: "ready", cases: x.cases.filter((c) => c.id !== pending.id) } : x));
      setNotice(m.deleted);
      justDeleted.current = true;
      setPending(null);
    } catch {
      setDeleteFailed(true);
    } finally {
      setDeleting(false);
    }
  }

  const cases = s.state === "ready" ? s.cases : NONE;
  const summaries = useSummaries(cases);
  const empty = s.state === "ready" && cases.length === 0;
  const rows = cases.map((c) => facts(c, summaries[c.id], now));

  return (
    <AppShell
      // the screen's one primary: in the top bar, or in the empty state when there is nothing to list
      top={<AppTopBar right={!empty && <ButtonLink href="/start" size="sm">{m.newCase}</ButtonLink>} />}
      mstep={<PageLine id="cases-line">{fmtNodes(m.mstep, { title: <b>{m.title}</b> })}</PageLine>}
      footer={<SiteFooter />}
      rail={<SideNav />}
      wide
    >
      <div className="cases">
        <h1 ref={headingRef} tabIndex={-1} className="app-h1 outline-none">
          {m.title}
        </h1>
        <p className="app-lead">{m.lead}</p>
        <p role="status" className="cases-done empty:hidden">
          {notice && (
            <>
              <Icon name="check" size={16} />
              {notice}
            </>
          )}
        </p>

        {s.state === "loading" && <ListSkeleton />}

        {s.state === "error" && (
          <div role="alert" className="notice red cases-block">
            <Icon name="alert" />
            <div className="flex flex-col items-start gap-3">
              <p>
                <b>{t.caseHome.loadError.title}</b> {t.caseHome.loadError.body}
              </p>
              <Button
                variant="quiet"
                size="sm"
                onClick={() => {
                  setS({ state: "loading" });
                  setAttempt((n) => n + 1);
                }}
              >
                {t.caseHome.loadError.retry}
              </Button>
            </div>
          </div>
        )}

        {empty && (
          <div className="cases-empty cases-block">
            <h2 className="app-h2">{m.empty.title}</h2>
            <p>{m.empty.body}</p>
            <ButtonLink href="/start">{m.empty.cta}</ButtonLink>
          </div>
        )}

        {rows.length > 0 && (
          <>
            <table className="caselist cases-block">
              <thead>
                <tr>
                  <th scope="col">{m.columns.case}</th>
                  <th scope="col">{m.columns.opened}</th>
                  <th scope="col">{m.columns.status}</th>
                  <th scope="col" className="r">
                    {m.columns.amount}
                  </th>
                  <th scope="col" className="r">
                    <span className="sr-only">{m.columns.actions}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((f) => (
                  <tr key={f.c.id}>
                    <td>
                      <b id={`case-t-${f.c.id}`} className="case-t">
                        {f.label}
                      </b>
                      {f.sub && <span className="sub">{f.sub}</span>}
                      <Due items={f.due} />
                    </td>
                    <td>{f.opened}</td>
                    <td>
                      <Status c={f.c} />
                    </td>
                    <td className="r">
                      <Amount f={f} />
                    </td>
                    <td className="r">
                      <Actions f={f} labelId={`case-t-${f.c.id}`} onDelete={() => setPending(f.c)} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            <ul className="caselist-m cases-block" aria-label={m.title}>
              {rows.map((f) => (
                <li key={f.c.id}>
                  <div className="cl-line">
                    <b id={`case-m-${f.c.id}`} className="case-t">
                      {f.label}
                    </b>
                    <span className="cl-opened">
                      <span className="sr-only">{fmt(m.opened, { time: f.opened })}</span>
                      <span aria-hidden="true">{f.opened}</span>
                    </span>
                  </div>
                  {f.sub && <span className="sub">{f.sub}</span>}
                  <div className="cl-line">
                    <Status c={f.c} />
                    <Amount f={f} />
                  </div>
                  <Due items={f.due} />
                  <Actions f={f} labelId={`case-m-${f.c.id}`} onDelete={() => setPending(f.c)} />
                </li>
              ))}
            </ul>

            <p className="small cases-note">{m.note}</p>
          </>
        )}
      </div>

      <Dialog.Root
        open={pending !== null}
        onOpenChange={(open) => {
          if (!open && !deleting) {
            setPending(null);
            setDeleteFailed(false);
          }
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className="dialog-overlay" />
          <Dialog.Content
            onCloseAutoFocus={(e) => {
              // the row that opened the dialog may be gone: land on the page heading instead
              if (justDeleted.current) {
                justDeleted.current = false;
                e.preventDefault();
                headingRef.current?.focus();
              }
            }}
            className="dialog"
          >
            <Dialog.Title className="app-h2">{m.dialog.title}</Dialog.Title>
            <Dialog.Description className="dialog-body">{m.dialog.body}</Dialog.Description>
            {deleteFailed && (
              <p role="alert" className="field-error">
                <Icon name="alert" />
                {t.caseHome.saveError}
              </p>
            )}
            {/* "Keep it" first: on top on phones, first in the row on wider screens */}
            <div className="dialog-acts">
              <Dialog.Close asChild>
                <Button variant="quiet" disabled={deleting}>
                  {m.dialog.cancel}
                </Button>
              </Dialog.Close>
              <Button variant="danger" loading={deleting} onClick={confirmDelete}>
                <Icon name="trash" />
                {m.dialog.confirm}
              </Button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </AppShell>
  );
}

/** The rail's sections: My cases (here), Check a seal (the landing's seal section, ruling R2), the sample cases. */
function SideNav() {
  const links: Array<{ href: string; icon: IconName; label: string; here?: boolean }> = [
    { href: "/cases", icon: "doc", label: m.nav.mine, here: true },
    { href: "/#seal", icon: "seal", label: m.nav.seal },
    { href: "/demo", icon: "chat", label: m.nav.demo },
  ];
  return (
    <nav className="rail side-nav" aria-label={m.nav.label}>
      {links.map((l) => (
        <Link key={l.href} href={l.href} className={cn(l.here && "on")} aria-current={l.here ? "page" : undefined}>
          <Icon name={l.icon} />
          {l.label}
        </Link>
      ))}
    </nav>
  );
}

type Facts = ReturnType<typeof facts>;
/** What one case shows, the same in the table and the stacked list. */
function facts(c: LocalCase, summary: Summary | undefined, now: number) {
  const sub = [summary?.payee && fmt(m.summary.payee, { payee: summary.payee }), c.isDemo && m.demo].filter(Boolean).join(". ");
  return {
    c,
    label: m.label[c.country],
    sub: sub ? `${sub}.` : "",
    opened: formatCaseTime(c.openedAt, c.tz, true),
    // before the summary has loaded, nothing (not "Not known yet")
    amount: summary ? (summary.amount ?? null) : undefined,
    due: c.status !== "sealed" && now ? caseDeadlines(c, new Date(now), summary?.iascForms) : [],
  };
}

/** How much and to whom, read from this device (masked), for every case: the facts that tell two cases apart. */
function useSummaries(cases: LocalCase[]): Record<string, Summary> {
  const [map, setMap] = useState<Record<string, Summary>>({});
  useEffect(() => {
    let live = true;
    Promise.all(
      cases.map((c) =>
        Promise.all([getJson<ReviewField[]>(c.id, "fields"), getJson<ReceiptSlot[]>(c.id, "receipts")]).then(
          // the IASC form count the report renders, from the same fields (fix round 1, Important 2)
          ([fields, receipts]): [string, Summary] => [c.id, { ...caseSummary({ country: c.country, fields, receipts }), iascForms: iascFormCount(fields) }],
          (): [string, Summary] => [c.id, {}],
        ),
      ),
    ).then((entries) => live && setMap(Object.fromEntries(entries)));
    return () => {
      live = false;
    };
  }, [cases]);
  return map;
}

/** The status in words, after a dot: petrol once sealed (a seal that holds), ink when the report is ready. */
function Status({ c }: { c: LocalCase }) {
  return (
    <span className={cn("status", c.status === "sealed" && "sealed", c.status === "report" && "ready")}>
      <i aria-hidden="true" />
      {m.status[c.status]}
    </span>
  );
}

function Amount({ f }: { f: Facts }) {
  if (f.amount === undefined) return null;
  return f.amount ? <span className="amt">{f.amount}</span> : <span className="amt unknown">{m.amountUnknown}</span>;
}

/** What is due and by when; overdue in red, in words. Not once sealed. */
function Due({ items }: { items: Facts["due"] }) {
  if (!items.length) return null;
  return (
    // lines, not a list: the stacked list's items are the cases themselves
    <div className="due">
      {items.map((d) => (
        <p key={d.id} className={cn(d.overdue && "over")}>
          {d.overdue && <Icon name="alert" size={16} />}
          <span>{dueText(d.text, d.left)}</span>
        </p>
      ))}
    </div>
  );
}

/** Open case (quiet), then Delete as an icon button named for the case it deletes. */
function Actions({ f, labelId, onDelete }: { f: Facts; labelId: string; onDelete: () => void }): ReactNode {
  return (
    <div className="acts">
      <ButtonLink href={`/case/${f.c.id}`} variant="quiet" size="sm" aria-describedby={labelId}>
        {m.open}
      </ButtonLink>
      <button type="button" onClick={onDelete} aria-label={fmt(m.deleteLabel, { label: f.label, time: f.opened })} className="iconbtn">
        <Icon name="trash" />
      </button>
    </div>
  );
}

function ListSkeleton() {
  return (
    <div role="status" aria-label={m.loading} className="cases-block flex flex-col">
      {[0, 1].map((i) => (
        <div key={i} className="flex flex-col gap-2 border-b border-line py-5">
          <span className="gh-skeleton block h-5 w-40 rounded-[4px]" />
          <span className="gh-skeleton block h-4 w-64 rounded-full" />
        </div>
      ))}
    </div>
  );
}

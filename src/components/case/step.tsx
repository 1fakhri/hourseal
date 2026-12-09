"use client";
// Shared pieces of the four core-loop screens: the device data hook, the step header (rail + title), the
// step lists used for extraction and sealing progress, inline notices and the per-screen states.
import { useCallback, useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { ArrowClockwise, ArrowLeft, Check, Info, Question, WarningOctagon } from "@phosphor-icons/react/dist/ssr";
import { t } from "@/i18n";
import { loadCaseData, type CaseData } from "@/lib/case/data";
import type { LocalCase } from "@/lib/store/db";
import { Button } from "@/ui/Button";
import { ButtonLink } from "@/ui/ButtonLink";
import { Panel } from "@/ui/Panel";
import { cn } from "@/ui/cn";
import { ProgressRail, type StepPath } from "./ProgressRail";

export type DataState = { state: "loading" } | { state: "error" } | { state: "ready"; data: CaseData; version: number };

let loads = 0;
/**
 * Everything this case keeps on the device (files, chat, receipts, extraction, review, packs). Reloaded every
 * time the screen is shown (also when the router restores it on Back); `version` changes with each load, so
 * screens key their local state to it and never act on an older copy.
 */
export function useCaseData(caseId: string) {
  const [s, setS] = useState<DataState>({ state: "loading" });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    loadCaseData(caseId).then(
      (data) => live && setS({ state: "ready", data, version: ++loads }),
      () => live && setS({ state: "error" }),
    );
    return () => {
      live = false;
    };
  }, [caseId, attempt]);
  const retry = useCallback(() => {
    setS({ state: "loading" });
    setAttempt((n) => n + 1);
  }, []);
  const set = useCallback((f: (d: CaseData) => CaseData) => setS((p) => (p.state === "ready" ? { ...p, data: f(p.data) } : p)), []);
  return { ...s, retry, set } as DataState & { retry: () => void; set: (f: (d: CaseData) => CaseData) => void };
}

/**
 * The progress rail, the step title and its one-line lead (`lead` null: none, as on Check, where the beats start
 * right under the title, UI gate 2 B2). The rail sits in the same centred 640 px column on every step (M6), one line
 * on phones (B2), and its current step is this screen's (m15).
 */
export function StepHeader({ c, at, title, lead, children }: { c: LocalCase; at: StepPath; title: string; lead: string | null; children?: ReactNode }) {
  return (
    <>
      <div className="mx-auto w-full max-w-[640px]">
        <ProgressRail caseId={c.id} status={c.status} at={at} compact />
      </div>
      <div className="flex flex-col gap-2">
        <Link
          href={`/case/${c.id}`}
          className="-ml-2 inline-flex min-h-12 items-center gap-1.5 self-start rounded-control px-2 text-small font-medium text-accent-ink transition-colors duration-150 hover:bg-accent-wash"
        >
          <ArrowLeft size={20} aria-hidden="true" />
          {t.step.back}
        </Link>
        <h1>{title}</h1>
        {lead && <p className="text-ink-secondary">{lead}</p>}
        {children}
      </div>
    </>
  );
}

export type StepState = "done" | "current" | "upcoming" | "failed";

/**
 * A short list of named steps with the current one highlighted (extraction, sealing). No spinner: the current
 * step carries a thin indeterminate bar. `label` names the list; the live region announces the current step.
 */
export function StepList({ label, steps, current, failed = false, states }: { label: string; steps: readonly string[]; current: number; failed?: boolean; states: { done: string; current: string; upcoming: string } }) {
  return (
    <div className="flex flex-col gap-3">
      <ol aria-label={label} className="flex flex-col gap-0">
        {steps.map((s, i) => {
          const st: StepState = i < current ? "done" : i === current ? (failed ? "failed" : "current") : "upcoming";
          return (
            <li key={s} className="relative flex items-start gap-3 pb-4 last:pb-0">
              {i < steps.length - 1 && (
                <span aria-hidden="true" className={cn("absolute left-[15px] top-8 h-[calc(100%-24px)] w-0.5 rounded-full", i < current ? "bg-accent" : "bg-line")} />
              )}
              <span
                aria-hidden="true"
                className={cn(
                  "relative grid size-8 shrink-0 place-items-center rounded-full border-2 text-caption font-semibold",
                  st === "done" && "border-accent bg-accent text-accent-on",
                  st === "current" && "border-accent-ink bg-surface text-accent-ink",
                  st === "failed" && "border-mismatch bg-mismatch-wash text-mismatch",
                  st === "upcoming" && "border-line-strong bg-surface text-ink-secondary",
                )}
              >
                {st === "done" ? <Check size={16} weight="bold" /> : st === "failed" ? <WarningOctagon size={16} /> : <span className="tabular-nums">{i + 1}</span>}
              </span>
              <span className="flex min-w-0 flex-1 flex-col gap-1.5 pt-1">
                <span className={cn("text-[17px] leading-6", st === "upcoming" ? "text-ink-secondary" : "font-medium text-ink")}>
                  {s}
                  <span className="sr-only">, {st === "done" ? states.done : st === "upcoming" ? states.upcoming : states.current}</span>
                </span>
                {st === "current" && <span aria-hidden="true" className="gh-progress relative h-[3px] w-28 overflow-hidden rounded-full text-accent-ink/70" />}
              </span>
            </li>
          );
        })}
      </ol>
      <p role="status" aria-live="polite" className="sr-only">
        {current < steps.length ? `${steps[current]}…` : steps.at(-1)}
      </p>
    </div>
  );
}

const TONES = {
  mismatch: { Icon: WarningOctagon, cls: "border-mismatch/30 bg-mismatch-wash", ink: "text-mismatch" },
  check: { Icon: Question, cls: "border-check/30 bg-check-wash", ink: "text-check" },
  info: { Icon: Info, cls: "border-info/25 bg-info-wash", ink: "text-info" },
} as const;

/** A notice inside the flow: icon + text (never colour alone). role="alert" for errors. */
export function Notice({ tone, children, alert = false, action, className }: { tone: keyof typeof TONES; children: ReactNode; alert?: boolean; action?: ReactNode; className?: string }) {
  const { Icon, cls, ink } = TONES[tone];
  return (
    <div role={alert ? "alert" : undefined} className={cn("flex flex-col gap-3 rounded-panel border p-4 sm:flex-row sm:items-start", cls, className)}>
      <div className="flex min-w-0 flex-1 items-start gap-3">
        <Icon size={20} aria-hidden="true" className={cn("mt-0.5 shrink-0", ink)} />
        <div className="min-w-0 flex-1 text-small text-ink">{children}</div>
      </div>
      {action}
    </div>
  );
}

/** The screen's own data could not be read (the case itself loaded). */
export function DataError({ onRetry }: { onRetry: () => void }) {
  return (
    <Notice
      tone="mismatch"
      alert
      action={
        <Button variant="secondary" onClick={onRetry} className="shrink-0">
          <ArrowClockwise size={20} aria-hidden="true" />
          {t.step.retry}
        </Button>
      }
    >
      {t.step.loadError}
    </Notice>
  );
}

/** "Do the earlier step first": icon, title, one line and the way there. */
export function StepEmpty({ icon, title, body, href, cta }: { icon: ReactNode; title: string; body: string; href: string; cta: string }) {
  return (
    <Panel className="flex flex-col items-start gap-4">
      <span className="grid size-12 place-items-center rounded-full bg-accent-wash text-accent-ink">{icon}</span>
      <h2>{title}</h2>
      <p className="text-ink-secondary">{body}</p>
      <ButtonLink href={href} className="w-full sm:w-auto">
        {cta}
      </ButtonLink>
    </Panel>
  );
}

/** Skeleton blocks shaped like the screen (no spinner). */
export function Skeleton({ label, blocks }: { label: string; blocks: string[] }) {
  return (
    <div role="status" aria-label={label} className="flex flex-col gap-4">
      {blocks.map((b, i) => (
        <span key={i} className={cn("gh-skeleton block rounded-panel", b)} />
      ))}
    </div>
  );
}

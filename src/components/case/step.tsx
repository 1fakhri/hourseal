"use client";
// Shared pieces of the four core-loop screens: the device data hook, the step header (title + lead), the
// step lists used for extraction and sealing progress, inline notices and the per-screen states.
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import Link from "next/link";
import {
  ArrowClockwise,
  ArrowLeft,
  Check,
  Info,
  Question,
  WarningOctagon,
} from "@phosphor-icons/react/dist/ssr";
import { t } from "@/i18n";
import { loadCaseData, type CaseData } from "@/lib/case/data";
import type { LocalCase } from "@/lib/store/db";
import { Button } from "@/ui/Button";
import { ButtonLink } from "@/ui/ButtonLink";
import { Panel } from "@/ui/Panel";
import { cn } from "@/ui/cn";
import type { StepPath } from "@/lib/case/steps";

export type DataState =
  | { state: "loading" }
  | { state: "error" }
  | { state: "ready"; data: CaseData; version: number };

let loads = 0;
type CaseDataHandle = DataState & {
  retry: () => void;
  set: (f: (d: CaseData) => CaseData) => void;
};

/** The case's data as the case shell loaded it: one load per screen, shared by the shell (its name) and the screen. */
const SharedCaseData = createContext<{
  caseId: string;
  handle: CaseDataHandle;
} | null>(null);

/**
 * Loads everything this case keeps on the device (files, chat, receipts, extraction, review, packs); `caseId` null
 * loads nothing. Reloaded every time the screen is shown (also when the router restores it on Back); `version` changes
 * with each load, so screens key their local state to it and never act on an older copy.
 */
export function useCaseDataLoad(caseId: string | null): CaseDataHandle {
  const [s, setS] = useState<DataState>({ state: "loading" });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!caseId) return;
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
  const set = useCallback(
    (f: (d: CaseData) => CaseData) =>
      setS((p) => (p.state === "ready" ? { ...p, data: f(p.data) } : p)),
    [],
  );
  return useMemo(
    () => ({ ...s, retry, set }) as CaseDataHandle,
    [s, retry, set],
  );
}

/** Shares `handle` (CaseShell's load) with every useCaseData for the same case below it. */
export function CaseDataProvider({
  caseId,
  handle,
  children,
}: {
  caseId: string;
  handle: CaseDataHandle;
  children: ReactNode;
}) {
  const value = useMemo(() => ({ caseId, handle }), [caseId, handle]);
  return (
    <SharedCaseData.Provider value={value}>{children}</SharedCaseData.Provider>
  );
}

/**
 * The case's data: inside the case shell, the shell's own copy (so a save made with `set`, or a reload with `retry`,
 * reaches the top bar too); elsewhere a load of its own.
 */
export function useCaseData(caseId: string): CaseDataHandle {
  const shared = useContext(SharedCaseData);
  const mine = shared?.caseId === caseId;
  const own = useCaseDataLoad(mine ? null : caseId);
  return mine ? shared.handle : own;
}

/**
 * The step title and its one-line lead (`lead` null: none, as on Check, where the beats start right under the title,
 * UI gate 2 B2), under a way back to the case home. The steps themselves are in the subbar under the header (CaseFrame:
 * StepBar), the one location signal; `at` is kept for the screens that pass it.
 */
export function StepHeader({
  c,
  title,
  lead,
  children,
  back = true,
  className,
}: {
  c: LocalCase;
  at: StepPath;
  title: string;
  lead: string | null;
  children?: ReactNode;
  /** the "Back to your case" link (Check drops it: the step nav leads back, R3 review I2) */
  back?: boolean;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col", className)}>
      {back && (
        <Link
          href={`/case/${c.id}`}
          className="link inline-flex min-h-12 items-center gap-1.5 self-start text-small"
        >
          <ArrowLeft size={18} aria-hidden="true" />
          {t.step.back}
        </Link>
      )}
      <h1 className={cn(back && "mt-1")}>{title}</h1>
      {lead && <p className="lead text-ink-2">{lead}</p>}
      {children && <div className="mt-3 flex flex-col gap-2">{children}</div>}
    </div>
  );
}

export type StepState = "done" | "current" | "upcoming" | "failed";

/**
 * A short list of named steps with the current one marked (extraction, sealing): information, so no circles and no
 * box. Each step on its own rule, its number (or a check once done) in ink-2 in a 24 px column; the current step in
 * ink 600 with a thin indeterminate line under it (no spinner); a failed step in red with its icon. `label` names the
 * list; the live region announces the current step.
 */
export function StepList({
  label,
  steps,
  current,
  failed = false,
  states,
}: {
  label: string;
  steps: readonly string[];
  current: number;
  failed?: boolean;
  states: { done: string; current: string; upcoming: string };
}) {
  return (
    <div className="flex flex-col">
      <ol aria-label={label} className="flex flex-col">
        {steps.map((s, i) => {
          const st: StepState =
            i < current
              ? "done"
              : i === current
                ? failed
                  ? "failed"
                  : "current"
                : "upcoming";
          return (
            <li
              key={s}
              data-step={st}
              className="grid grid-cols-[24px_minmax(0,1fr)] gap-x-2 border-t border-line py-2.5 first:border-t-0 first:pt-0"
            >
              <span aria-hidden="true" className="flex h-[27px] items-center">
                {st === "done" ? (
                  <Check size={18} weight="bold" className="text-ok" />
                ) : st === "failed" ? (
                  <WarningOctagon size={20} className="text-red" />
                ) : (
                  <span
                    className={cn(
                      "num",
                      st === "current"
                        ? "font-semibold text-ink"
                        : "text-ink-2",
                    )}
                  >
                    {i + 1}
                  </span>
                )}
              </span>
              <span className="flex min-w-0 flex-col gap-2">
                <span
                  className={cn(
                    st === "upcoming"
                      ? "text-ink-2"
                      : st === "failed"
                        ? "font-semibold text-red"
                        : st === "current"
                          ? "font-semibold text-ink"
                          : "text-ink",
                  )}
                >
                  {s}
                  <span className="sr-only">
                    ,{" "}
                    {st === "done"
                      ? states.done
                      : st === "upcoming"
                        ? states.upcoming
                        : states.current}
                  </span>
                </span>
                {st === "current" && (
                  <span
                    aria-hidden="true"
                    className="gh-progress relative h-[3px] w-28 overflow-hidden rounded-full text-brand"
                  />
                )}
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
  mismatch: { Icon: WarningOctagon, ink: "text-red" },
  check: { Icon: Question, ink: "text-needs" },
  info: { Icon: Info, ink: "text-brand" },
} as const;

/** A status line's words: its first sentence (the phrase that says what it is) bold in ink, then the rest plain. */
export function leadBold(children: ReactNode): ReactNode {
  if (typeof children !== "string") return children;
  const m = /^(.+?[.!?])(\s+[\s\S]*)?$/.exec(children);
  if (!m || !m[2]) return <b className="font-semibold">{children}</b>;
  return (
    <>
      <b className="font-semibold">{m[1]}</b>
      {m[2]}
    </>
  );
}

/**
 * A status line inside the flow (taste-8 ruling 3): the coloured icon, then the words in ink, their first phrase bold.
 * Never a coloured bar, never colour alone, never a tinted box. role="alert" for errors. `action` sits under the words
 * on a phone, beside them from sm up.
 */
export function Notice({
  tone,
  children,
  alert = false,
  action,
  className,
}: {
  tone: keyof typeof TONES;
  children: ReactNode;
  alert?: boolean;
  action?: ReactNode;
  className?: string;
}) {
  const { Icon, ink } = TONES[tone];
  return (
    <div
      role={alert ? "alert" : undefined}
      data-tone={tone}
      className={cn(
        "flex flex-col gap-2 py-0.5 sm:flex-row sm:items-start sm:gap-4",
        className,
      )}
    >
      <div className="flex min-w-0 flex-1 items-start gap-3">
        <Icon
          size={22}
          weight="bold"
          aria-hidden="true"
          className={cn("mt-0.5 shrink-0", ink)}
        />
        <div className="min-w-0 flex-1 text-ink">{leadBold(children)}</div>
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
        <Button variant="line" onClick={onRetry} className="shrink-0">
          <ArrowClockwise size={20} aria-hidden="true" />
          {t.step.retry}
        </Button>
      }
    >
      {t.step.loadError}
    </Notice>
  );
}

/** "Do the earlier step first": title, one line and the way there (`icon` is no longer drawn: no icon tiles). */
export function StepEmpty({
  title,
  body,
  href,
  cta,
}: {
  icon?: ReactNode;
  title: string;
  body: string;
  href: string;
  cta: string;
}) {
  return (
    <Panel className="flex flex-col items-start gap-3">
      <h2>{title}</h2>
      <p className="text-ink-2">{body}</p>
      <ButtonLink href={href} className="w-full sm:w-auto">
        {cta}
      </ButtonLink>
    </Panel>
  );
}

/** Skeleton blocks shaped like the screen (no spinner). */
export function Skeleton({
  label,
  blocks,
}: {
  label: string;
  blocks: string[];
}) {
  return (
    <div role="status" aria-label={label} className="flex flex-col gap-4">
      {blocks.map((b, i) => (
        <span key={i} className={cn("gh-skeleton block rounded-[2px]", b)} />
      ))}
    </div>
  );
}

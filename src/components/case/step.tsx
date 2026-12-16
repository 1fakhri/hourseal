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
import { t } from "@/i18n";
import { loadCaseData, type CaseData } from "@/lib/case/data";
import type { LocalCase } from "@/lib/store/db";
import { Button } from "@/ui/Button";
import { ButtonLink } from "@/ui/ButtonLink";
import { cn } from "@/ui/cn";
import { Icon } from "@/ui/Icon";

export type DataState =
  | { state: "loading" }
  | { state: "error" }
  | { state: "ready"; data: CaseData; version: number };

let loads = 0;

/** The last copy of each case's data a screen in this tab showed (empty on the server and on a first load). */
const knownData = new Map<string, { data: CaseData; version: number }>();
/** A case deleted from this device: no screen opens on its old data. */
export const forgetCaseData = (caseId: string) => void knownData.delete(caseId);
/** Two copies with the same content (the token map's entries; a file's bytes by its size and type, its sha256 is listed). */
const snapshot = (d: CaseData) =>
  JSON.stringify(d, (_k, v: unknown) => (v instanceof Map ? [...v.entries()] : v instanceof Blob ? `blob:${v.size}:${v.type}` : v));
const sameData = (a: CaseData, b: CaseData) => a === b || snapshot(a) === snapshot(b);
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
  // a screen opened from another (Evidence to Check) starts from the copy that one showed, never a loading skeleton
  // under a nameless top bar; the device store is still read, and a different copy replaces it as a new version
  const [s, setS] = useState<DataState>(() => {
    const k = caseId ? knownData.get(caseId) : undefined;
    return k ? { state: "ready", ...k } : { state: "loading" };
  });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!caseId) return;
    let live = true;
    loadCaseData(caseId).then(
      // the same data as on screen: the same version, so the screen keeps its state (and its pen draws once)
      (data) => live && setS((p) => (p.state === "ready" && sameData(p.data, data) ? p : { state: "ready", data, version: ++loads })),
      () => live && setS({ state: "error" }),
    );
    return () => {
      live = false;
    };
  }, [caseId, attempt]);
  // the copy on screen, saves made with `set` included, is the one the next screen starts from
  useEffect(() => {
    if (caseId && s.state === "ready") knownData.set(caseId, { data: s.data, version: s.version });
  }, [caseId, s]);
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
 * "Back to your case" over a step's title, on a phone only: from 721 px the rail's "Your case" leads home, and below it
 * a screen with no action bar Back (Seal) has nothing else that does.
 */
export function BackToCase({ c }: { c: Pick<LocalCase, "id"> }) {
  return (
    <Link href={`/case/${c.id}`} className="link mb-1 inline-flex min-h-12 items-center gap-1.5 self-start text-sm md:hidden">
      <Icon name="left" size={16} />
      {t.step.back}
    </Link>
  );
}

/**
 * The step title and its one-line lead (`lead` null: none, as on Check, where the beats start right under the title,
 * UI gate 2 B2). On the v3 screens the way back to the case home is the rail's "Your case" and the action bar's Back;
 * `back` (the case) puts a phone-only "Back to your case" over the title (BackToCase) for Seal, which has no action bar.
 */
export function StepHeader({
  title,
  lead,
  children,
  back,
  className,
}: {
  title: string;
  lead: string | null;
  children?: ReactNode;
  /** the case to go back to: the phone's "Back to your case" over the title (Seal: no action bar) */
  back?: Pick<LocalCase, "id">;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col", className)}>
      {back && <BackToCase c={back} />}
      <h1 className="app-h1">{title}</h1>
      {lead && <p className="app-lead">{lead}</p>}
      {children && <div className="mt-3 flex flex-col gap-2">{children}</div>}
    </div>
  );
}

export type StepState = "done" | "current" | "upcoming" | "failed";

/**
 * A short list of named steps with the current one marked (extraction, sealing; v3 `.progress-steps`): each step on its
 * own rule with a 22 px mark, ink and a check once done, an ink ring while it runs, a pale ring to come; a failed step in
 * red with the alert icon and its words. `label` names the list; the live region announces the current step.
 */
export function StepList({
  label,
  steps,
  current,
  failed = false,
  states,
  meta,
}: {
  label: string;
  steps: readonly string[];
  current: number;
  failed?: boolean;
  states: { done: string; current: string; upcoming: string };
  /** a small note at the end of each step's row ("2 files, 1 report"), when the screen's list has that column */
  meta?: readonly (string | undefined)[];
}) {
  return (
    <div className="flex flex-col">
      <ol aria-label={label} className="progress-steps">
        {steps.map((s, i) => {
          const st: StepState = i < current ? "done" : i === current ? (failed ? "failed" : "current") : "upcoming";
          return (
            <li key={s} data-step={st} className={st === "done" ? "done" : st === "upcoming" ? "todo" : st === "failed" ? "failed" : "now"}>
              <span aria-hidden="true" className="pi">
                {st === "done" ? <Icon name="check" size={16} /> : st === "failed" ? <Icon name="alert" /> : null}
              </span>
              <span>
                {s}
                <span className="sr-only">, {st === "done" ? states.done : st === "upcoming" ? states.upcoming : states.current}</span>
              </span>
              {meta && <span className="small">{meta[i]}</span>}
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

/** mismatch: an error, red (`.notice.red`); check: something to look at, the alert in ink; info: words only */
const TONES = {
  mismatch: { icon: true, cls: "notice red" },
  check: { icon: true, cls: "notice" },
  info: { icon: false, cls: "notice" },
} as const;

/**
 * On a sample case, under its call to 1930 or the IASC website: plainly a sample (V3 final fix F3), the first sentence
 * bold. The link above it keeps working: that is what a real case does. Nothing on a real case.
 */
export function SampleCall({ c, className }: { c: Pick<LocalCase, "isDemo" | "country">; className?: string }) {
  if (!c.isDemo) return null;
  return <p className={cn("sample-call", className)}>{leadBold(t.shell.sampleCall[c.country])}</p>;
}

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
 * A notice in the flow (v3 `.notice`): a flat well with the alert icon and the words, their first phrase bold in ink;
 * red (`.notice.red`) for an error. Never colour alone. role="alert" for errors. `action` sits under the words.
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
  const { icon, cls } = TONES[tone];
  return (
    <div role={alert ? "alert" : undefined} data-tone={tone} className={cn(cls, className)}>
      {icon && <Icon name="alert" />}
      <div className="flex min-w-0 flex-col items-start gap-3">
        <div>{leadBold(children)}</div>
        {action}
      </div>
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
        <Button variant="line" size="sm" onClick={onRetry}>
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
    <div className="flex flex-col items-start gap-3 border-t border-line pt-6">
      <h2>{title}</h2>
      <p className="text-ink-2">{body}</p>
      <ButtonLink href={href} className="w-full sm:w-auto">
        {cta}
      </ButtonLink>
    </div>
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

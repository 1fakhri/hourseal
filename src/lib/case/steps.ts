// The four steps of a case (Evidence, Check, Report, Seal) and the one rule for their states, shared by the step rail,
// the phone's step line and the case home (moved unchanged from components/case/ProgressRail.tsx).
import type { LocalCase } from "@/lib/store/db";

export const STEPS = [
  { status: "evidence", path: "evidence" },
  { status: "review", path: "review" },
  { status: "report", path: "report" },
  { status: "sealed", path: "pack" },
] as const satisfies ReadonlyArray<{ status: LocalCase["status"]; path: string }>;

/** Index of the current step; a sealed case has every step done. */
export function stepIndex(status: LocalCase["status"]) {
  return STEPS.findIndex((s) => s.status === status);
}

export type StepPath = (typeof STEPS)[number]["path"];

export type StepState = "done" | "now" | "todo";
/**
 * Each step's state, the one rule for the step tabs and the rail's checklist (R6 review I2). `here`: the screen's own
 * step (-1 on the case home). The screen's own step is "now" and never done; a step is done once the case has moved past
 * it, or the screen is past it (the Seal screen ticks Report), or the case is sealed. On the case home the step the case
 * is at is "now" (the step to do next).
 */
export function stepStates(status: LocalCase["status"], here: number): StepState[] {
  const reached = stepIndex(status);
  const allDone = status === "sealed";
  const next = here < 0 && !allDone ? reached : -1;
  return STEPS.map((_, i) => (i === here ? "now" : i < reached || i < here || allDone ? "done" : i === next ? "now" : "todo"));
}

/** Check's three questions, shown under Check in the rail while it is the screen's step. */
export type CheckSub = "mismatch" | "numbers" | "who";
export const CHECK_SUBS = ["mismatch", "numbers", "who"] as const satisfies readonly CheckSub[];

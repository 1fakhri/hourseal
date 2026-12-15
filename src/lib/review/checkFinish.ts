// The Check's last click (V3 final fix F2). When "The numbers" is the last page (no "Who you paid" page), one click
// both confirms the numbers and leaves for the report: the answers saved must be the ones with that confirmation in, and
// the report waits until every question is answered, read from those answers, whichever page is last. Reads the beats
// only; decides nothing about pairing (H-1).
import type { CheckSub } from "@/lib/case/steps";
import type { ReviewField } from "./buildFields";
import { buildBeats, checkPages, confirmNumbers } from "./beats";
import type { ReviewInputs, ReviewState } from "./model";

export type CheckFinish = {
  /** the answers to save: `state`, with the click's own confirmation of the numbers in when it gives one */
  state: ReviewState;
  /** the fields those answers build, saved beside them for the report */
  fields: ReviewField[];
  /** the report when every question is answered, else the first question still open */
  to: "report" | CheckSub;
};

/** `confirm`: the click confirms the numbers too (the numbers page's primary); already confirmed, nothing changes. */
export function finishCheck(inputs: ReviewInputs, state: ReviewState, { confirm }: { confirm: boolean }): CheckFinish {
  const before = buildBeats(inputs, state);
  const s = confirm && !before.done.numbers ? confirmNumbers(state, before) : state;
  const b = s === state ? before : buildBeats(inputs, s);
  if (b.ready) return { state: s, fields: b.view.fields, to: "report" };
  const pages = checkPages(b);
  const open: CheckSub | null = b.gate.kind === "suspects" ? "who" : b.gate.kind;
  return { state: s, fields: b.view.fields, to: open && pages.includes(open) ? open : pages[pages.length - 1] };
}

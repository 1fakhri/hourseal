// The verify page's overall verdict and its "It proves" copy, from the per-file results and the seal check. Pure.
import { fmt, t } from "@/i18n";

const v = t.verify.verdict;
const pr = t.verify.proves;

export type SealState = "checking" | "ok" | "failed";
export type VerdictKind = "none" | "checking" | "unchanged" | "different" | "unreadable" | "unconfirmed";
export type VerdictInput = {
  unchanged: number;
  different: number;
  unreadable: number;
  /** files still being hashed */
  pending: number;
  seal: SealState;
  /** sealed files in the record, and how many of them a dropped file matched */
  sealed: number;
  matched: number;
  /** the names of the different files, as dropped */
  names?: string[];
};
/** `others`: the files that are fine, said under the headline in body weight (never joined to it with a "·"). */
export type Verdict = { kind: VerdictKind; headline: string; detail?: string; others?: Array<{ tone: "ok" | "neutral"; text: string }> };

const files = (n: number) => (n === 1 ? v.file : fmt(v.files, { n }));
const list = (names: string[]) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")}${v.and}${names.at(-1)}`);

/**
 * The headline is the one verdict that matters (UI gate 2, M3): "1 file is different" (red), with the files that are
 * fine on their own line below ("2 other files unchanged since sealing", green). Green only when every checked file
 * is unchanged and the seal is confirmed; a failed seal overrides both (the results then prove nothing).
 */
export function verdict(i: VerdictInput): Verdict {
  const total = i.unchanged + i.different + i.unreadable + i.pending;
  if (total === 0) return { kind: "none", headline: "" };
  if (i.seal === "failed") return { kind: "unconfirmed", headline: t.verify.failedTitle, detail: v.unconfirmedDetail };
  if (i.pending > 0 || i.seal === "checking") return { kind: "checking", headline: v.checking };
  const ok = i.unchanged ? { tone: "ok" as const, text: fmt(i.unchanged === 1 ? v.othersOne : v.others, { n: i.unchanged }) } : null;
  const unread = i.unreadable ? fmt(v.unreadable, { n: files(i.unreadable) }) : "";
  if (i.different) {
    const names = i.names ?? [];
    const detail = names.length ? fmt(names.length === 1 ? v.differentOne : v.differentMany2, { names: list(names) }) : undefined;
    const others = [...(ok ? [ok] : []), ...(unread ? [{ tone: "neutral" as const, text: unread }] : [])];
    return { kind: "different", headline: fmt(i.different === 1 ? v.different : v.differentMany, { n: files(i.different) }), detail, ...(others.length ? { others } : {}) };
  }
  if (i.unreadable) return { kind: "unreadable", headline: unread, detail: v.unreadableDetail, ...(ok ? { others: [ok] } : {}) };
  const left = i.sealed - i.matched;
  return { kind: "unchanged", headline: fmt(v.unchanged, { n: files(i.unchanged) }), detail: left > 0 ? fmt(left === 1 ? v.notChecked : v.notCheckedMany, { n: left }) : v.allChecked };
}

export type Proves = { title: string; body: string; tone: "ok" | "neutral" };

/** "It proves", conditional on the results: what a match would prove, what the checked files prove, or nothing. */
export function proves(i: { seal: SealState; kind: VerdictKind; unchanged: number; different?: number; unreadable?: number; time?: string; authority?: string }): Proves {
  if (i.seal === "failed") return { title: pr.meansTitle, body: pr.failed, tone: "neutral" };
  if (i.seal === "checking" || !i.time) return { title: pr.title, body: pr.checking, tone: "neutral" };
  const p = { time: i.time, authority: i.authority ?? "", n: i.unchanged };
  const same = fmt(i.unchanged === 1 ? pr.sameOne : pr.same, p);
  if (i.kind === "unchanged") return { title: pr.title, body: fmt(i.unchanged === 1 ? pr.unchangedOne : pr.unchanged, p), tone: "ok" };
  if (i.kind === "different") {
    if (!i.unchanged) return { title: pr.title, body: pr.differentNone, tone: "neutral" };
    const d = i.different ?? 1;
    return { title: pr.title, body: `${same} ${d > 1 ? fmt(pr.notMany, { n: d }) : pr.notOne}`, tone: "neutral" };
  }
  // a file that could not be read: what the readable unchanged ones prove; the unread one proves nothing
  if (i.kind === "unreadable" && i.unchanged) {
    return { title: pr.title, body: `${same} ${(i.unreadable ?? 1) > 1 ? pr.unreadMany : pr.unreadOne}`, tone: "neutral" };
  }
  // nothing checked yet (or only files that could not be read): what a match proves, under a confirmed seal
  return { title: pr.title, body: fmt(pr.none, p), tone: "ok" };
}

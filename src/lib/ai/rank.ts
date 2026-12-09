// The order suspects are kept in before every 30-suspect cap (the model's output, the rules, and their merge). The
// scammer writes the chat and can flood it with numbers or steer the model, so what the money went to always survives:
//   1. payment destinations (a payment's toToken; in the merge, the model's AND the rules' payments)
//   2. identifiers the receipt names (receipt.* sources)
//   3. UPI IDs
//   4. accounts and phone numbers, by first appearance in the chat
//   5. the rest (names)
// `prefer` tokens go first within their group (the rules' own finds in the merge). The case-number hint
// (detect.isCaseNumberAt) is deliberately NOT a sort key: it only changes the review's wording.
type S = { token: string; kind: string; sourceIds: string[] };

export const MAX_SUSPECTS = 30;
/** In the merge, this many of the rules' own finds are kept whatever the model listed. */
export const RULES_RESERVED = 10;

const firstAt = (s: S): number => {
  let best = Infinity;
  for (const id of s.sourceIds) {
    const m = /^m(\d+)$/.exec(id);
    if (m) best = Math.min(best, Number(m[1]));
  }
  return best;
};

export function rankSuspects<T extends S>(list: T[], o: { payTo: Iterable<string | undefined>; prefer?: Set<string> }): T[] {
  const payTo = new Set([...o.payTo].filter((t): t is string => !!t));
  const group = (s: T) =>
    payTo.has(s.token)
      ? 0
      : s.sourceIds.some((id) => id.startsWith("receipt."))
        ? 1
        : s.kind === "UPI"
          ? 2
          : s.kind === "ACC" || s.kind === "PH" || s.kind === "CASE"
            ? 3
            : 4;
  return list
    .map((s, i) => ({ s, i, g: group(s), p: o.prefer?.has(s.token) ? 0 : 1, at: firstAt(s) }))
    .sort((a, b) => a.g - b.g || a.p - b.p || (a.g >= 2 && a.g <= 3 ? a.at - b.at : 0) || a.i - b.i)
    .map((x) => x.s);
}

/** The first `max` of a ranked list, with up to `reserved` of the `keep` tokens always among them (ranked order kept). */
export function capWithReserve<T extends S>(ranked: T[], keep: Set<string>, max = MAX_SUSPECTS, reserved = RULES_RESERVED): T[] {
  const picked = new Set<string>();
  for (const s of ranked) if (keep.has(s.token) && picked.size < Math.min(reserved, max)) picked.add(s.token);
  for (const s of ranked) {
    if (picked.size >= max) break;
    picked.add(s.token);
  }
  return ranked.filter((s) => picked.has(s.token));
}

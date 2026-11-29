// The order suspects are kept in before every 30-suspect cap (the model's output, the rules, and their merge). The
// scammer writes the chat and can flood it with numbers, so what the money went to always survives:
//   1. payment destinations (a payment's toToken)
//   2. identifiers the receipt names (receipt.* sources)
//   3. UPI IDs, accounts and phone numbers, by first appearance in the chat
//   4. the rest (names)
// Within each group, numbers written after a case keyword (a hint, see detect.isCaseNumberAt) go last.
type S = { token: string; kind: string; sourceIds: string[] };

export const MAX_SUSPECTS = 30;

const firstAt = (s: S): number => {
  let best = Infinity;
  for (const id of s.sourceIds) {
    const m = /^m(\d+)$/.exec(id);
    if (m) best = Math.min(best, Number(m[1]));
  }
  return best;
};

export function rankSuspects<T extends S>(list: T[], o: { payTo: Iterable<string | undefined>; caseLike?: Set<string> }): T[] {
  const payTo = new Set([...o.payTo].filter((t): t is string => !!t));
  const group = (s: T) =>
    payTo.has(s.token) ? 0 : s.sourceIds.some((id) => id.startsWith("receipt.")) ? 1 : ["UPI", "ACC", "PH"].includes(s.kind) ? 2 : 3;
  return list
    .map((s, i) => ({ s, i, g: group(s), c: o.caseLike?.has(s.token) ? 1 : 0, at: firstAt(s) }))
    .sort((a, b) => a.g - b.g || a.c - b.c || (a.g === 2 ? a.at - b.at : 0) || a.i - b.i)
    .map((x) => x.s);
}

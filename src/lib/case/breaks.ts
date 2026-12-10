// Where an identifier may break across lines (U6 item 5): right after "@", ".", "/", "-" or "_", the points a reader
// splits a UPI ID, an e-mail, a URL or a reference at, so a narrow phone never strands a lone "s" from a UPI ID.
// Only break *opportunities* are added (rendered as <wbr>, see components/case/Breakable): the text is never changed,
// so what is copied or sealed is exactly the value, with no zero-width character in it.

const BREAK_AFTER = new Set(["@", ".", "/", "-", "_"]);
/** A piece before a break keeps at least this many characters (its break character included), the rest at least 2. */
const MIN_HEAD = 3;
const MIN_TAIL = 2;

/** The value cut at its natural break points; joined back it is exactly the value. */
export function breakSegments(value: string): string[] {
  const out: string[] = [];
  let start = 0;
  for (let i = 0; i < value.length - 1; i++) {
    const c = value[i];
    // a run of break characters ("://", "..") stays together: break only after its last one
    if (!BREAK_AFTER.has(c) || BREAK_AFTER.has(value[i + 1])) continue;
    if (i + 1 - start < MIN_HEAD || value.length - (i + 1) < MIN_TAIL) continue;
    out.push(value.slice(start, i + 1));
    start = i + 1;
  }
  out.push(value.slice(start));
  return out;
}

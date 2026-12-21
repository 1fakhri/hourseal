// The report's free text (the story and the chronology) never shows more than the last 4 digits of a personal ID
// (mock judging round 3: the India sample's "Your Aadhaar 4821 XXXX 9034", swapped back from [AADHAAR-1] on the
// device, read as a privacy slip in the report). Device only, on the text as displayed, copied and put in letters:
// what is sent to the AI and the sealed files are unchanged.
//
// The report's convention, kept here:
//  - an ID that is the user's own and never a scammer's detail (Aadhaar, PAN, NIK or a card number): last 4 only;
//  - a number already partly masked (an account "50100XXXX6375", a card "4111 XXXX XXXX 1234"): last 4 only, like the
//    report's "account ending 6375";
//  - the scammer's UPI ID, account, phone and the payment reference stay in full: they are what the report is for.
import { TOKEN_KINDS } from "@/lib/privacy/tokens";
import type { TokenMap } from "@/lib/privacy/tokenize";

/** a number written with digits, mask characters (X * •) and single spaces or hyphens between them */
const RUN = /(?<![A-Za-z0-9*•])[\dXx*•]+(?:[ \-][\dXx*•]+)*/g;
const WORDISH = /[\p{L}\p{N}*•]/u;
// India PAN: five letters, four digits, a letter (capitals, as printed)
const PAN = /\b[A-Z]{5}\d{4}[A-Z]\b/g;
const AADHAAR_WORD = /aadha?ar|\buid(?:ai)?\b|आधार/i;
const CARD_WORD = /\b(?:card|kartu|debit|credit|kredit|atm|nik|ktp)\b/i;
const WINDOW = 40;
const PRIVATE_KINDS = new Set<string>(["AADHAAR", "NIK", "PAN"] satisfies (typeof TOKEN_KINDS)[number][]);

const digits = (s: string) => s.replace(/\D/g, "");

/** every digit but the last 4 as "X", the layout kept: "4821 XXXX 9034" → "XXXX XXXX 9034" */
export function lastFour(s: string): string {
  let keep = 4;
  const out = s.split("");
  for (let i = out.length - 1; i >= 0; i--) {
    if (!/\d/.test(out[i])) continue;
    if (keep > 0) keep--;
    else out[i] = "X";
  }
  return out.join("");
}

/** The values of the user's own IDs in a token map (Aadhaar, NIK, PAN): masked wherever they appear. */
export function privateIds(map: TokenMap | undefined): string[] {
  if (!map) return [];
  return [...map.values()].filter((e) => PRIVATE_KINDS.has(e.kind)).map((e) => e.value);
}

/**
 * `text` with every personal ID down to its last 4 digits. `ids`: values known to be the user's own IDs (from the
 * token map), masked wherever they appear, however they are spaced.
 */
export function maskIds(text: string, ids: string[] = []): string {
  if (!text) return text;
  // the review rebuilds its fields on every answer: the same story is masked again and again
  const key = ids.join("\u0000") + "\u0001" + text;
  const hit = cache.get(key);
  if (hit !== undefined) return hit;
  const out = maskUncached(text, ids);
  if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value!);
  cache.set(key, out);
  return out;
}
const cache = new Map<string, string>();
const CACHE_MAX = 64;

function maskUncached(text: string, ids: string[]): string {
  const known = new Set(ids.map(digits).filter((d) => d.length >= 8));
  let out = text.replace(RUN, (run, at: number) => {
    // too short to be an ID (a time, a day, a year): most runs, so said first
    if (run.length < 8) return run;
    // a whole number, not part of a word ("xerox", "Box12")
    if (WORDISH.test(text[at - 1] ?? "") || WORDISH.test(text[at + run.length] ?? "")) return run;
    const d = digits(run);
    const masks = (run.match(/[Xx*•]/g) ?? []).length;
    // partly masked: at least two mask characters and some digits ("4821 XXXX 9034", "XXXX4821", "50100XXXX6375")
    if (masks >= 2 && d.length >= 3 && d.length + masks >= 8) return d.length > 4 ? lastFour(run) : run;
    if (masks > 0 || d.length < 8) return run;
    if (known.has(d)) return lastFour(run);
    const around = text.slice(Math.max(0, at - WINDOW), at) + " " + text.slice(at + run.length, at + run.length + WINDOW);
    if (d.length === 12 && AADHAAR_WORD.test(around)) return lastFour(run);
    if (d.length >= 13 && d.length <= 19 && CARD_WORD.test(around)) return lastFour(run);
    // a card written in groups of four ("4111 1111 1111 1234")
    if (d.length === 16 && /^\d{4}([ \-])\d{4}\1\d{4}\1\d{4}$/.test(run)) return lastFour(run);
    return run;
  });
  // a PAN is only ever the user's own (the AI is sent [PAN-n]); never an IFSC ("SBIN0001234": four letters)
  out = out.replace(PAN, (p) => "XXXXXX" + p.slice(-4));
  return out;
}

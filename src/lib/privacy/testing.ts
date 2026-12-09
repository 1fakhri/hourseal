// Test helper: what detokenize(tokenize(x)) gives back. Exact, except a name that shares its label with another form
// of the same name (UI gate 2, M1: "Dewi" and "Dewi Lestari" are one person, one label): it reads back as the form
// first seen. Only NAME spans may differ; every number, handle and code round-trips exactly.
import type { Span, TokenMap } from "./tokenize";

export function roundTripOf(text: string, r: { map: TokenMap; spans: Span[] }): string {
  let out = "";
  let p = 0;
  for (const s of r.spans) {
    const v = r.map.get(s.token)?.value ?? s.raw;
    if (v !== s.raw && s.kind !== "NAME") throw new Error(`a ${s.kind} span would not round-trip`);
    out += text.slice(p, s.start) + v;
    p = s.end;
  }
  return out + text.slice(p);
}

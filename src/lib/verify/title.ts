// The verify page's neutral case title (UI gate 2, M13; direction §8 "the case title, no personal data") and the
// sealer's local time (m12). Both come from the public record only: the playbook (the country) and the TSA time.
// The record has no time zone, so the time is the country's main one (India time, Jakarta time for Indonesia).
import { fmt, t } from "@/i18n";
import { formatWhen } from "@/lib/case/format";
import type { PublicPack } from "./pack";

const k = t.verify.case;

export const COUNTRY_TZ = { in: "Asia/Kolkata", id: "Asia/Jakarta" } as const;

/** "10 Dec 2026, 12:29 AM" and "India time": the sealed moment in the country's main zone. */
export function sealedLocal(pack: Pick<PublicPack, "manifest" | "tsaTime">): { time: string; zone: string } {
  const c = pack.manifest.playbookId;
  return { time: formatWhen(pack.tsaTime, COUNTRY_TZ[c]), zone: k.zone[c] };
}

/**
 * "UPI payment in India, sealed 10 Dec 2026, 12:29 AM India time" (a sentence, no middle-dot meta): no names, numbers or amounts. Without `sealed`
 * (the seal did not verify) the time is left out: the page never states a time it could not confirm.
 */
export function packTitle(pack: Pick<PublicPack, "manifest" | "tsaTime">, sealed = true): string {
  const c = pack.manifest.playbookId;
  if (!sealed) return fmt(k.titleShort, { country: k.country[c], what: k.what[c] });
  const { time, zone } = sealedLocal(pack);
  return fmt(k.title, { country: k.country[c], what: k.what[c], time, zone });
}

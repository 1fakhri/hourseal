import { env } from "@/server/env";
import { freeTsaPaceLimiter, guarded } from "@/server/limits";
import { supabasePacks } from "@/server/packs";
import { createSealHandler } from "@/server/sealHandler";
import { getCaseOwnerForSession } from "@/server/session";
import { createPacer, createTimestamper, tsaTargets, type Timestamper } from "@/server/timestamp";

// Two TSAs at 8 s each plus the pace wait (~1 s), verification and the insert: under 30 s.
export const maxDuration = 30;

let timestamper: Timestamper | undefined;

export const POST = createSealHandler({
  getCaseOwnerForSession,
  guarded,
  packs: () => supabasePacks,
  // Built on first use: env is read at request time, never at build time.
  timestamp: () =>
    (timestamper ??= createTimestamper({
      tsas: tsaTargets(env.TSA_PRIMARY, env.TSA_FALLBACK, createPacer(freeTsaPaceLimiter(), { key: "freetsa" })),
      log: (l) => console.info(JSON.stringify({ route: "seal", attempt: true, ...l })),
    })),
});

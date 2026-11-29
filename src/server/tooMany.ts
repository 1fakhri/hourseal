import "server-only";
import { SLOW_DOWN_MESSAGE } from "./limits";

/** The one generic 429 for every limited route, with the seconds until the refused window resets. */
export const tooMany = (retryAfter: number): Response =>
  Response.json(
    { error: SLOW_DOWN_MESSAGE },
    { status: 429, headers: { "cache-control": "no-store", "retry-after": String(Math.max(1, Math.ceil(retryAfter))) } },
  );

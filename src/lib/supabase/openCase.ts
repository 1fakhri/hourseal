// Opens the server side of a case from the browser: an anonymous session (created if there is none) and a
// `cases` row holding only the country, created by POST /api/case (owner = the session's uid). No personal data.
import { OfflineError, postApi } from "./api";
import { supabaseBrowser } from "./client";

export class OpenCaseError extends Error {
  constructor(
    readonly kind: "offline" | "server",
    cause?: unknown,
  ) {
    super(kind, { cause });
  }
}

const looksOffline = (e: unknown) => {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return true;
  const err = e as { name?: string; message?: string; status?: number } | null;
  return err?.name === "AuthRetryableFetchError" || err?.status === 0 || /fetch|network|load failed/i.test(err?.message ?? "");
};
const fail = (e: unknown): never => {
  throw new OpenCaseError(looksOffline(e) ? "offline" : "server", e);
};

export async function openServerCase(country: "in" | "id"): Promise<string> {
  const sb = supabaseBrowser();
  try {
    const { data } = await sb.auth.getSession();
    if (!data.session) {
      const { error } = await sb.auth.signInAnonymously();
      if (error) fail(error);
    }
    // The server creates the row (clients have no INSERT on cases). postApi renews a stale or revoked
    // session and retries once on a 401.
    const res = await postApi("/api/case", { country });
    if (!res.ok) fail(res.status === 429 ? { status: 429, message: "rate limited" } : { status: res.status });
    const body = (await res.json().catch(() => null)) as { id?: unknown } | null;
    if (typeof body?.id !== "string") fail(null);
    return body!.id as string;
  } catch (e) {
    if (e instanceof OpenCaseError) throw e;
    if (e instanceof OfflineError) throw new OpenCaseError("offline", e);
    return fail(e);
  }
}

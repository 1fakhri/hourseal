// Opens the server side of a case from the browser: an anonymous session (created if there is none) and a
// `cases` row holding only the country (owner defaults to auth.uid() under RLS). No personal data.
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
    const insert = () => sb.from("cases").insert({ country, is_demo: false }).select("id").single();
    let r = await insert();
    // a stale or revoked session on this browser: start a fresh anonymous one and try once more
    if (r.error && data.session && (r.status === 401 || /jwt/i.test(r.error.message))) {
      await sb.auth.signOut({ scope: "local" });
      const { error } = await sb.auth.signInAnonymously();
      if (error) fail(error);
      r = await insert();
    }
    if (r.error || !r.data) fail(r.error);
    return r.data!.id as string;
  } catch (e) {
    if (e instanceof OpenCaseError) throw e;
    return fail(e);
  }
}

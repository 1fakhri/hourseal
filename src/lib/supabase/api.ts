// POSTs JSON to our own API routes with the anonymous session's cookies. A 401 (an expired access token, or
// no session) refreshes the session, or signs in anonymously again, without asking the user, then retries once.
import { supabaseBrowser } from "./client";

export class OfflineError extends Error {}

async function renewSession(): Promise<void> {
  const sb = supabaseBrowser();
  const { data } = await sb.auth.getSession(); // also refreshes an expired access token
  if (data.session) {
    const { error } = await sb.auth.refreshSession();
    if (!error) return;
    await sb.auth.signOut({ scope: "local" });
  }
  await sb.auth.signInAnonymously();
}

export async function postApi(path: "/api/extract" | "/api/seal" | "/api/demo-case" | "/api/case", body: unknown): Promise<Response> {
  const send = () =>
    fetch(path, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      credentials: "same-origin",
      cache: "no-store",
    });
  try {
    const res = await send();
    if (res.status !== 401) return res;
    try {
      await renewSession();
    } catch {
      return res;
    }
    return await send();
  } catch (e) {
    if (typeof navigator !== "undefined" && navigator.onLine === false) throw new OfflineError("offline", { cause: e });
    throw new OfflineError("network", { cause: e });
  }
}

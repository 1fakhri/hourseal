// Starts a judge's demo case: an anonymous session (kept if one exists), a server-made demo `cases` row
// (/api/demo-case sets is_demo), and the LocalCase on this device. The sample files are added on the
// evidence step, through the same reading code as a real upload.
import { zoneForCountry } from "@/lib/case/clock";
import { saveCase } from "@/lib/store/db";
import { demoPaidAt } from "./timeline";
import { postApi } from "@/lib/supabase/api";
import { supabaseBrowser } from "@/lib/supabase/client";

export type DemoFail = "offline" | "server" | "slow" | "storage";
export class DemoStartError extends Error {
  constructor(
    readonly kind: DemoFail,
    cause?: unknown,
  ) {
    super(kind, { cause });
  }
}

export const DEMO_VICTIM = { in: "Meera Iyer", id: "Dewi Lestari" } as const;
/** Both sample chats are written day first (India and Indonesia). Passed when they are read, so the sample case
 * never asks "Which way are the dates written?" on days 1 to 12; a chat the person adds is still asked. */
export const DEMO_DATE_ORDER = "dmy" as const;
export const DEMO_FILES = {
  in: ["in-chat.zip", "in-receipt.png"],
  id: ["id-chat.zip", "id-receipt-1.png", "id-receipt-2.png"],
} as const;

export async function startDemoCase(country: "in" | "id", now = new Date()): Promise<string> {
  let id: string;
  try {
    const sb = supabaseBrowser();
    const { data } = await sb.auth.getSession();
    if (!data.session) {
      const { error } = await sb.auth.signInAnonymously();
      if (error) throw error;
    }
    const res = await postApi("/api/demo-case", { country }); // renews a stale session itself, once
    if (res.status === 429) throw new DemoStartError("slow");
    if (!res.ok) throw new DemoStartError("server");
    const body = (await res.json().catch(() => null)) as { id?: unknown } | null;
    if (typeof body?.id !== "string") throw new DemoStartError("server");
    id = body.id;
  } catch (e) {
    if (e instanceof DemoStartError) throw e;
    const offline = typeof navigator !== "undefined" && navigator.onLine === false;
    const err = e as { name?: string; message?: string } | null;
    const net = offline || err?.name === "AuthRetryableFetchError" || e?.constructor?.name === "OfflineError" || /fetch|network|load failed/i.test(err?.message ?? "");
    throw new DemoStartError(net ? "offline" : "server", e);
  }
  try {
    await saveCase({
      id,
      country,
      role: "victim",
      tz: zoneForCountry(country, "UTC", true).tz,
      openedAt: now.toISOString(),
      // the sample files are dated from this moment (lib/demo/timeline): paid 12 minutes ago
      scamAt: demoPaidAt(country, now.toISOString()),
      scamAtSource: "demo",
      isDemo: true,
      status: "evidence",
    });
  } catch (e) {
    throw new DemoStartError("storage", e);
  }
  return id;
}

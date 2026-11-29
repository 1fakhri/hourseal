import "server-only";
// The caller's Supabase session (anonymous sessions allowed) and case ownership, server-side.
import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";
import { env } from "./env";

export type SessionContext = {
  userId: string;
  /** The case when the caller owns `caseId`; null when it does not exist or is not theirs. */
  ownedCase(caseId: string): Promise<{ country: "in" | "id" | null } | null>;
};

/** null when the request carries no valid session. */
export async function getCaseOwnerForSession(): Promise<SessionContext | null> {
  const store = await cookies();
  const supabase = createServerClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY, {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (list) => {
        // a refreshed session is written back on the route's response
        try {
          for (const c of list) store.set(c.name, c.value, c.options);
        } catch {
          // read-only context: ignore
        }
      },
    },
  });

  // getUser() asks the Auth server, so a signed-out or revoked session is refused (recipes §4).
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return null;
  const userId = data.user.id;

  return {
    userId,
    async ownedCase(caseId) {
      // RLS already limits cases to the owner; the explicit owner check is defence in depth.
      const { data: row, error: qErr } = await supabase
        .from("cases")
        .select("id, owner, country")
        .eq("id", caseId)
        .maybeSingle();
      if (qErr || !row || row.owner !== userId) return null;
      return { country: row.country === "in" || row.country === "id" ? row.country : null };
    },
  };
}

import "server-only";
// The service-role side of the demo purge. Server-only module.
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { env } from "./env";
import type { PurgeStore } from "./purgeDemoHandler";

let admin: SupabaseClient | undefined;
function client(): SupabaseClient {
  admin ??= createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  return admin;
}

export const purgeDemoStore: PurgeStore = {
  async oldDemoCases(cutoffIso, limit) {
    const { data, error } = await client()
      .from("cases")
      .select("id, owner")
      .eq("is_demo", true)
      .lt("created_at", cutoffIso)
      .order("created_at")
      .limit(limit);
    if (error) throw new Error("lookup failed");
    return (data ?? []) as Array<{ id: string; owner: string }>;
  },
  async deleteCasesWithPacks(ids) {
    const c = client();
    // packs reference each other inside a case (composite FK on prev_pack_id): cut the links, then delete
    const cut = await c.from("packs").update({ prev_pack_id: null }).in("case_id", ids);
    if (cut.error) throw new Error("unlink failed");
    const packs = await c.from("packs").delete().in("case_id", ids);
    if (packs.error) throw new Error("packs delete failed");
    const cases = await c.from("cases").delete().in("id", ids);
    if (cases.error) throw new Error("cases delete failed");
  },
  async anonymousOwnersWithoutCases(owners) {
    const c = client();
    const out: string[] = [];
    for (const o of owners) {
      const { count, error } = await c.from("cases").select("id", { count: "exact", head: true }).eq("owner", o);
      if (error) throw new Error("count failed");
      if (count) continue;
      const { data } = await c.auth.admin.getUserById(o);
      if (data.user?.is_anonymous) out.push(o);
    }
    return out;
  },
  async deleteUser(id) {
    const { error } = await client().auth.admin.deleteUser(id);
    if (error) throw new Error("user delete failed");
  },
};

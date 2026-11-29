import "server-only";
// Packs are written only by the server, with the service role, after the TSA reply passed every
// check (RLS denies inserts to authenticated users: migration 0002). Server-only module.
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { env } from "./env";
import type { PacksStore } from "./sealHandler";

let admin: SupabaseClient | undefined;
function client(): SupabaseClient {
  admin ??= createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  return admin;
}

export const supabasePacks: PacksStore = {
  async latest(caseId) {
    const { data, error } = await client()
      .from("packs")
      .select("id, version")
      .eq("case_id", caseId)
      .order("version", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) throw new Error("packs lookup failed");
    return data ? { id: data.id as string, version: data.version as number } : null;
  },
  async insert(row) {
    const { data, error } = await client().from("packs").insert(row).select("id").single();
    // 23505: unique (case_id, version) or slug taken; 23503: prev_pack_id no longer the same case's pack
    if (error?.code === "23505" || error?.code === "23503") return { conflict: true };
    if (error || !data) throw new Error("packs insert failed");
    return { id: data.id as string };
  },
};

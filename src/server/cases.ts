import "server-only";
// Real cases are written only by the server (service role), through /api/case: clients cannot insert into
// public.cases (migration 0005). is_demo is explicitly false here; demo rows come from demoCases.ts.
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { env } from "./env";

let admin: SupabaseClient | undefined;
function client(): SupabaseClient {
  admin ??= createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  return admin;
}

export async function createCase(owner: string, country: "in" | "id"): Promise<string> {
  const { data, error } = await client().from("cases").insert({ owner, country, is_demo: false }).select("id").single();
  if (error || !data) throw new Error("case insert failed"); // includes the per-owner cap trigger
  return data.id as string;
}

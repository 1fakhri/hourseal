import "server-only";
// Demo cases are written only by the server with the service role: the `is_demo` flag is never the
// client's to set (migration 0004). Server-only module.
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { env } from "./env";

let admin: SupabaseClient | undefined;
function client(): SupabaseClient {
  admin ??= createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  return admin;
}

export async function demoCases(owner: string, country: "in" | "id"): Promise<string> {
  const { data, error } = await client().from("cases").insert({ owner, country, is_demo: true }).select("id").single();
  if (error || !data) throw new Error("demo case insert failed");
  return data.id as string;
}

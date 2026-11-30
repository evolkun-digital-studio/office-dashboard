import "server-only";
import { removeFilePrefix } from "@/lib/files-cleanup";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

let client: SupabaseClient | undefined;

/** Service role is confined to server modules; Supabase never manages app authentication. */
export function supabaseServer() {
  if (!client) {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !key) throw new Error("Missing Supabase storage configuration.");
    client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
  }
  return client;
}

export const chatBucket = () => process.env.SUPABASE_BUCKET || "chat-files";
export const chatStorage = () => supabaseServer().storage.from(chatBucket());

/** Callers construct the prefix only after Firebase session and room authorization. */
export async function removeStoragePrefix(prefix: string) {
  await removeFilePrefix(chatStorage(), prefix);
}

// Server secrets: the environment first (supabase secrets set ...), else Supabase Vault through
// public.fc_secret(), which only the service role can call. Lets the app run before anyone types secrets.
import { admin } from "./fc_admin.ts";

const cache = new Map<string, Promise<string>>();
export function secret(envName: string, vaultName: string): Promise<string> {
  const env = Deno.env.get(envName);
  if (env) return Promise.resolve(env);
  if (!cache.has(vaultName)) {
    cache.set(vaultName, (async () => {
      const { data, error } = await admin.rpc("fc_secret", { n: vaultName });
      if (error) { cache.delete(vaultName); return ""; }
      return String(data || "");
    })());
  }
  return cache.get(vaultName)!;
}

export const cronSecret = () => secret("FC_CRON_SECRET", "fc_cron_secret");
export const encryptionKey = () => secret("FC_ENCRYPTION_KEY", "fc_encryption_key");
export const appUrl = () => (Deno.env.get("FC_APP_URL") || "https://forgecontent-peach.vercel.app").replace(/\/+$/, "");

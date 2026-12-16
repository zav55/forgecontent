// Forge Content sign-in check, shared by every fc_ edge function.
// Reuses ForgeOS's login as-is: the caller must send
//   Authorization: Bearer <Supabase access token>   (same Supabase Auth users as ForgeOS)
//   x-forgeos-session: <forgeos_session_token>      (HMAC-signed by whop-auth / verify-email with SESSION_SIGNING_SECRET)
// and both must name the same email. The session token only exists for a live Forge membership.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.120.0";

export const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info, x-forgeos-session",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "content-type": "application/json" } });
}

function b64url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function b64urlDecode(s: string): string {
  s = s.replace(/-/g, "+").replace(/_/g, "/");
  while (s.length % 4) s += "=";
  return atob(s);
}

// Same check as ForgeOS ai-reply's verifySessionToken.
export async function verifySessionToken(token: string): Promise<{ email: string; exp: number } | null> {
  const secret = Deno.env.get("SESSION_SIGNING_SECRET") || "";
  if (!secret || !token || !token.includes(".")) return null;
  try {
    const [body, sig] = token.split(".");
    const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    const expected = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(body)));
    if (b64url(expected) !== sig) return null;
    const claims = JSON.parse(b64urlDecode(body));
    if (!claims || typeof claims.exp !== "number" || claims.exp < Date.now() / 1000) return null;
    return claims;
  } catch (_) {
    return null;
  }
}

export async function requireMember(
  req: Request,
  admin: SupabaseClient,
): Promise<{ userId: string; email: string } | { error: string; status: number }> {
  const jwt = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!jwt) return { error: "not_signed_in", status: 401 };
  const { data, error } = await admin.auth.getUser(jwt);
  const email = (data?.user?.email || "").toLowerCase();
  if (error || !data?.user || !email) return { error: "not_signed_in", status: 401 };
  const claims = await verifySessionToken(req.headers.get("x-forgeos-session") || "");
  if (!claims || String(claims.email || "").toLowerCase() !== email) return { error: "no_membership", status: 403 };
  return { userId: data.user.id, email };
}

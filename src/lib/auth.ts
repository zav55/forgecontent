// Sign-in reuses ForgeOS's login exactly (see zav55/forgeos app/forgeos-app-fixed.html):
//  • inside Whop: the Whop user token → ForgeOS `whop-auth` → one-time Supabase login (magic-link token_hash)
//  • in a browser: Supabase 6-digit email code → ForgeOS `verify-email`
// Both return the HMAC-signed forgeos_session_token, kept in localStorage like ForgeOS does.
// Same Supabase project, same users: a ForgeOS member is already a Forge Content user.
import { sb, SUPABASE_ANON, SUPABASE_URL } from "./supabase";

const FN = `${SUPABASE_URL}/functions/v1/`;
const TOKEN_KEY = "forgeos_session_token";

export type Entitlement = { valid: boolean; reason?: string; email?: string; session_token?: string; auth?: { email: string; token_hash: string } };

export const sessionToken = () => { try { return localStorage.getItem(TOKEN_KEY) || ""; } catch { return ""; } };
function keep(ent: Entitlement) {
  try {
    if (ent.valid && ent.session_token) localStorage.setItem(TOKEN_KEY, ent.session_token);
    if (ent.email) localStorage.setItem("forgeos_user_email", ent.email);
  } catch { /* private mode */ }
}

function whopTokenFromUrl(): string {
  const q = new URLSearchParams(location.search);
  return q.get("whop-user-token") || q.get("whop_user_token") || q.get("whop-dev-user-token") || "";
}

// Same handshake ForgeOS uses with the Whop parent frame.
export function whopToken(): Promise<string> {
  const t = whopTokenFromUrl();
  if (t || window.parent === window) return Promise.resolve(t);
  return new Promise((resolve) => {
    let done = false;
    const finish = (v: string) => { if (!done) { done = true; window.removeEventListener("message", onMsg); resolve(v); } };
    function onMsg(ev: MessageEvent) {
      if (ev.source !== window.parent) return;
      const d = ev.data || {};
      const tok = d.token || d.userToken || d.payload?.token || "";
      if (tok) finish(String(tok));
    }
    window.addEventListener("message", onMsg);
    try { window.parent.postMessage({ type: "whop:get-user-token" }, "*"); } catch { /* ignore */ }
    try { window.parent.postMessage({ type: "GET_USER_TOKEN" }, "*"); } catch { /* ignore */ }
    setTimeout(() => finish(""), 1200);
  });
}

export async function signInWithWhop(token: string): Promise<Entitlement> {
  const res = await fetch(FN + "whop-auth", {
    method: "POST",
    headers: { "content-type": "application/json", Authorization: `Bearer ${SUPABASE_ANON}`, apikey: SUPABASE_ANON },
    body: JSON.stringify({ token }),
  });
  const ent: Entitlement = await res.json().catch(() => ({ valid: false, reason: "network" }));
  if (ent.valid && ent.auth?.token_hash) {
    const { data } = await sb.auth.getSession();
    if (data.session?.user.email?.toLowerCase() !== ent.auth.email.toLowerCase()) {
      if (data.session) await sb.auth.signOut({ scope: "local" });
      const r = await sb.auth.verifyOtp({ type: "magiclink", token_hash: ent.auth.token_hash });
      if (r.error) return { valid: false, reason: "login_failed" };
    }
  }
  keep(ent);
  return ent;
}

// The server reads the email from the Supabase session, never from us.
export async function checkMembership(): Promise<Entitlement> {
  const { data } = await sb.auth.getSession();
  const tok = data.session?.access_token;
  if (!tok) return { valid: false, reason: "not_signed_in" };
  const res = await fetch(FN + "verify-email", {
    method: "POST",
    headers: { "content-type": "application/json", Authorization: `Bearer ${tok}`, apikey: SUPABASE_ANON },
    body: "{}",
  });
  const ent: Entitlement = await res.json().catch(() => ({ valid: false, reason: "network" }));
  keep(ent);
  return ent;
}

// Plain-language sign-in errors: network problems, rate limits and bad addresses each say what to do.
function codeError(error: { message?: string; status?: number; name?: string }): Error {
  const msg = (error.message || "").toLowerCase();
  if (error.name === "AuthRetryableFetchError" || error.status === 0 || msg.includes("fetch") || msg.includes("network"))
    return new Error("Your browser couldn't reach the sign-in server. Check your connection, or pause ad/privacy blockers or VPN for this site, then try again.");
  if (error.status === 429 || msg.includes("rate") || msg.includes("seconds"))
    return new Error("A code was asked for just now. Wait a minute, then try again (or use the code already in your inbox).");
  if (msg.includes("invalid") && msg.includes("email")) return new Error("That email address doesn't look right.");
  return new Error(`We couldn't send the code (${error.message || "unknown error"}). Try again in a moment.`);
}

export async function sendCode(email: string) {
  let result;
  try { result = await sb.auth.signInWithOtp({ email, options: { shouldCreateUser: true } }); }
  catch (e) { throw codeError(e as Error); } // the request never reached the server
  if (result.error) throw codeError(result.error);
}

export async function verifyCode(email: string, code: string) {
  const { error } = await sb.auth.verifyOtp({ email, token: code, type: "email" });
  if (error) {
    if (error.name === "AuthRetryableFetchError" || error.status === 0) throw codeError(error);
    throw new Error("That code didn't work or has expired. Check it, or ask for a new one.");
  }
}

export async function signOut() {
  try { localStorage.removeItem(TOKEN_KEY); } catch { /* ignore */ }
  await sb.auth.signOut({ scope: "local" });
}

export function reasonText(reason?: string): string {
  switch (reason) {
    case "no_membership":
    case "expired":
    case "no_subscription":
    case "not_active":
    case "owner_inactive":
      return "Forge Content is for Forge community members. Join or renew on Whop, then sign in again.";
    case "team_invite":
      return "You have a team invite waiting in ForgeOS. Open ForgeOS to answer it first.";
    case "server_not_configured":
      return "Sign-in isn't set up on the server yet.";
    case "network":
      return "We couldn't reach the server. Check your connection and try again.";
    default:
      return "We couldn't confirm your membership. Try again in a moment.";
  }
}

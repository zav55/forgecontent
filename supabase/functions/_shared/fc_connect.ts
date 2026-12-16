// Instagram connect (Facebook Login for Business). Official OAuth only: no passwords ever.
// Secrets: FC_META_APP_ID, FC_META_APP_SECRET; FC_APP_URL and the encryption key have defaults (fc_secrets.ts).
import { admin } from "./fc_admin.ts";
import { encrypt } from "./fc_crypto.ts";
import { GRAPH, graph } from "./fc_ig.ts";
import { UserError } from "./fc_errors.ts";
import { encryptionKey } from "./fc_secrets.ts";

export const SCOPES = [
  "instagram_basic", "instagram_content_publish", "instagram_manage_comments", "instagram_manage_insights",
  "pages_show_list", "pages_read_engagement", "business_management",
].join(",");
const APP_ID = () => Deno.env.get("FC_META_APP_ID") || "";
const REDIRECT = () => `${Deno.env.get("SUPABASE_URL")}/functions/v1/fc_ig_callback`;
const enc = new TextEncoder();

async function hmac(data: string) {
  const key = await crypto.subtle.importKey("raw", enc.encode(`state:${await encryptionKey()}`), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(data))))).replace(/[+/=]/g, (c) => ({ "+": "-", "/": "_", "=": "" }[c]!));
}

export async function connectUrl(userId: string, pageId: string | null) {
  if (!APP_ID()) throw new UserError("Instagram connect isn't set up yet (Meta app missing).");
  const body = btoa(JSON.stringify({ u: userId, p: pageId, exp: Date.now() + 15 * 60_000 })).replace(/=+$/, "");
  const state = `${body}.${await hmac(body)}`;
  const qs = new URLSearchParams({ client_id: APP_ID(), redirect_uri: REDIRECT(), state, scope: SCOPES, response_type: "code" });
  return `https://www.facebook.com/${(Deno.env.get("FC_GRAPH_VERSION") || "v24.0")}/dialog/oauth?${qs}`;
}

export async function readState(state: string): Promise<{ u: string; p: string | null } | null> {
  const [body, sig] = state.split(".");
  if (!body || !sig || (await hmac(body)) !== sig) return null;
  const s = JSON.parse(atob(body));
  return s.exp > Date.now() ? s : null;
}

type FbPage = { id: string; name: string; access_token: string; instagram_business_account?: { id: string; username: string; name?: string; profile_picture_url?: string; followers_count?: number } };

// code → long-lived user token → Facebook Pages → each linked Instagram account (page tokens don't expire).
export async function finishConnect(userId: string, pageId: string | null, code: string) {
  const secret = Deno.env.get("FC_META_APP_SECRET") || "";
  const short = await fetch(`${GRAPH}/oauth/access_token?${new URLSearchParams({ client_id: APP_ID(), client_secret: secret, redirect_uri: REDIRECT(), code })}`).then((r) => r.json());
  if (!short.access_token) throw new Error("code_exchange_failed");
  const long = await fetch(`${GRAPH}/oauth/access_token?${new URLSearchParams({ grant_type: "fb_exchange_token", client_id: APP_ID(), client_secret: secret, fb_exchange_token: short.access_token })}`).then((r) => r.json());
  const userToken = long.access_token || short.access_token;
  const pages = await graph("me/accounts", userToken, { fields: "id,name,access_token,instagram_business_account{id,username,name,profile_picture_url,followers_count}", limit: "100" });
  const found = (pages.data as FbPage[]).filter((p) => p.instagram_business_account);
  const saved: { id: string; username: string; page_id: string | null }[] = [];
  for (const p of found) {
    const ig = p.instagram_business_account!;
    const { data } = await admin.from("fc_ig_accounts").upsert({
      user_id: userId, ig_user_id: ig.id, username: ig.username, name: ig.name || ig.username, picture_url: ig.profile_picture_url || null,
      followers: ig.followers_count ?? null, fb_page_id: p.id, token_enc: await encrypt(p.access_token), status: "ok", connected_at: new Date().toISOString(),
    }, { onConflict: "user_id,ig_user_id" }).select("id,username,page_id").single();
    if (data) saved.push(data);
  }
  // Link: the page we came from (matching handle, or the only account), else match by handle / create pages.
  const { data: myPages } = await admin.from("fc_pages").select("id,handle,name,avatar_path").eq("user_id", userId);
  const byHandle = (h: string) => (myPages || []).find((x) => x.handle.replace(/^@/, "").toLowerCase() === h.toLowerCase());
  for (const a of saved) {
    if (a.page_id) continue;
    let target: string | null = null;
    if (pageId) {
      const only = saved.filter((s) => !s.page_id).length === 1;
      const page = (myPages || []).find((x) => x.id === pageId);
      if (page && (page.handle.replace(/^@/, "").toLowerCase() === a.username.toLowerCase() || only)) target = pageId;
    } else {
      target = byHandle(a.username)?.id || null;
      if (!target) {
        const ig = found.find((f) => f.instagram_business_account!.username === a.username)!.instagram_business_account!;
        const { data: created } = await admin.from("fc_pages").insert({ user_id: userId, name: (ig.name || ig.username).slice(0, 60), handle: `@${ig.username}` }).select("id").single();
        target = created?.id || null;
      }
    }
    if (target) await linkAccount(userId, a.id, target);
  }
  return { accounts: saved.length };
}

// Points a page at an Instagram account and fills in its name, handle and picture when they're empty.
export async function linkAccount(userId: string, accountId: string, pageId: string) {
  const { data: acct } = await admin.from("fc_ig_accounts").select("*").eq("id", accountId).eq("user_id", userId).maybeSingle();
  const { data: page } = await admin.from("fc_pages").select("*").eq("id", pageId).eq("user_id", userId).maybeSingle();
  if (!acct || !page) throw new UserError("Account or page not found.");
  await admin.from("fc_ig_accounts").update({ page_id: null }).eq("page_id", pageId);
  await admin.from("fc_ig_accounts").update({ page_id: pageId }).eq("id", accountId);
  const patch: Record<string, string> = {};
  if (!page.handle) patch.handle = `@${acct.username}`;
  if (!page.avatar_path && acct.picture_url) {
    try {
      const r = await fetch(acct.picture_url);
      if (r.ok) {
        const path = `${userId}/${pageId}/avatar-${Date.now()}.jpg`;
        const up = await admin.storage.from("fc_avatars").upload(path, new Uint8Array(await r.arrayBuffer()), { contentType: "image/jpeg" });
        if (!up.error) patch.avatar_path = path;
      }
    } catch (_) { /* keep initials */ }
  }
  if (Object.keys(patch).length) await admin.from("fc_pages").update(patch).eq("id", pageId);
  return { ok: true };
}

export async function unlinkAccount(userId: string, pageId: string) {
  await admin.from("fc_ig_accounts").update({ page_id: null }).eq("page_id", pageId).eq("user_id", userId);
  return { ok: true };
}

// Instagram API with Facebook Login (graph.facebook.com) — official endpoints only:
// Business Discovery (other professional accounts), Content Publishing, comments, insights.
import { admin } from "./fc_admin.ts";
import { decrypt } from "./fc_crypto.ts";
import { logUsage } from "./fc_usage.ts";

export const GRAPH = `https://graph.facebook.com/${Deno.env.get("FC_GRAPH_VERSION") || "v24.0"}`;

export class GraphError extends Error {
  constructor(public status: number, public code: number, public subcode: number, message: string) { super(message); }
}

// deno-lint-ignore no-explicit-any
export async function graph(path: string, token: string, params: Record<string, string> = {}, method: "GET" | "POST" = "GET"): Promise<any> {
  const qs = new URLSearchParams({ ...params, access_token: token });
  const r = method === "GET"
    ? await fetch(`${GRAPH}/${path}?${qs}`)
    : await fetch(`${GRAPH}/${path}`, { method: "POST", body: qs });
  const data = await r.json().catch(() => ({}));
  if (!r.ok || data?.error) {
    const e = data?.error || {};
    throw new GraphError(r.status, Number(e.code || 0), Number(e.error_subcode || 0), String(e.message || `graph ${r.status}`));
  }
  return data;
}

export type IgAccount = { id: string; user_id: string; page_id: string | null; ig_user_id: string; username: string; token: string };

// The connected account to act as: the page's own, else any working account of the user (for research).
export async function igAccountFor(userId: string, pageId?: string | null): Promise<IgAccount | null> {
  const { data } = await admin.from("fc_ig_accounts").select("*").eq("user_id", userId).eq("status", "ok");
  if (!data?.length) return null;
  const row = data.find((a) => pageId && a.page_id === pageId) || (pageId ? null : data[0]) || data[0];
  return { id: row.id, user_id: row.user_id, page_id: row.page_id, ig_user_id: row.ig_user_id, username: row.username, token: await decrypt(row.token_enc) };
}

export async function markBroken(accountId: string) {
  await admin.from("fc_ig_accounts").update({ status: "broken" }).eq("id", accountId);
}

export type DiscoveredMedia = {
  id: string; caption?: string; media_type?: string; media_url?: string; thumbnail_url?: string; permalink?: string;
  timestamp?: string; like_count?: number; comments_count?: number;
};
export type Discovered = {
  id: string; username: string; name?: string; biography?: string; profile_picture_url?: string;
  followers_count?: number; media_count?: number; media?: { data: DiscoveredMedia[] };
};

// Business Discovery: another professional account's public profile + recent posts. Free, uses our own token.
export async function businessDiscovery(acct: IgAccount, username: string, mediaLimit = 25): Promise<Discovered | null> {
  const fields = `business_discovery.username(${username}){id,username,name,biography,profile_picture_url,followers_count,media_count,` +
    `media.limit(${mediaLimit}){id,caption,media_type,media_url,thumbnail_url,permalink,timestamp,like_count,comments_count}}`;
  try {
    const data = await graph(acct.ig_user_id, acct.token, { fields });
    await logUsage(acct.user_id, "instagram", "business_discovery");
    return data?.business_discovery || null;
  } catch (e) {
    if (e instanceof GraphError && (e.code === 190 || e.code === 10 || e.code === 200)) { await markBroken(acct.id); throw e; }
    if (e instanceof GraphError && (e.code === 110 || e.code === 100)) return null; // not found, or a personal account
    throw e;
  }
}

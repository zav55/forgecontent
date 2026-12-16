import { sb } from "./supabase";
import { sessionToken, checkMembership } from "./auth";

export type FontSetting = { kind: "google"; family: string } | { kind: "upload"; path: string; file?: string } | null;
export type Page = {
  id: string; name: string; handle: string; avatar_path: string | null; theme: string; agent_notes: string;
  name_font: FontSetting; quote_font: FontSetting; card_bg: string; card_text: string; quote_size: number; created_at: string;
  posts_per_day: number; copy_ratio: number; caption_style: string; hashtags: string; gemini_images: boolean; gemini_per_week: number;
  post_times: string[]; auto_post: boolean; reels_mode: "by_hand" | "auto"; dm_cap: number;
  use_best_time: boolean; best_time: string | null; starter_bio: string | null;
};
export type Post = {
  id: string; page_id: string; for_date: string; kind: "card" | "gemini" | "carousel"; quote: string; author: string | null; caption: string;
  status: "ready" | "scheduled" | "publishing" | "posted" | "by_hand" | "failed"; image_url: string | null; created_at: string; made_by: "hand" | "agent";
  scheduled_at: string | null; posted_at: string | null; permalink: string | null; post_error: string | null;
  reel_status: "by_hand" | "scheduled" | "processing" | "posted" | "failed"; reel_url: string | null;
  slides: string[] | null; slide_urls: string[] | null; pin: boolean;
};
export type LinkPage = { id: string; page_id: string; slug: string; title: string; bio: string; buttons: { label: string; url: string }[] };
export type Trend = { id: string; page_id: string; topic: string; accounts: number; note: string | null; week_start: string; used: boolean };
export type IgAccount = { id: string; page_id: string | null; ig_user_id: string; username: string; name: string; picture_url: string | null; followers: number | null; status: "ok" | "broken" };
export type QueueItem = {
  id: string; page_id: string; username: string; name: string | null; picture_url: string | null; followers: number | null; engagement: number | null;
  last_post_at: string | null; bio: string | null; comment_text: string | null; post_permalink: string | null; dm_text: string;
  status: "new" | "sent" | "skipped" | "saved"; score: number | null; created_at: string; acted_at: string | null;
};
export type Rules = { min_followers: number; max_followers: number; active_days: number; bio_include: string; bio_skip: string };
export type Reference = { id: string; page_id: string; username: string; flag: "quiet" | "dropping" | "not_found" | "personal" | null; created_at: string };
export type RefAccount = { username: string; name: string | null; picture_url: string | null; followers: number | null; status: string; last_post_at: string | null; fetched_at: string | null };
export type RefPost = {
  ig_media_id: string; username: string; permalink: string | null; caption: string | null; media_type: string | null; media_url: string | null;
  likes: number; comments: number; posted_at: string | null; score: number; is_quote: boolean | null; quote: string | null; quote_author: string | null;
};
export type Quote = { id: string; page_id: string | null; text: string; author: string | null; origin: "copied" | "original"; score: number; status: "bank" | "used" | "skipped"; source_url: string | null; created_at: string };
export type Settings = { user_id: string; timezone: string; gemini_key_hint: string | null; queue_rules?: Rules; dm_notes?: string };

export const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

export const avatarUrl = (path: string | null) => (path ? sb.storage.from("fc_avatars").getPublicUrl(path).data.publicUrl : null);

export async function uid(): Promise<string> {
  const { data } = await sb.auth.getSession();
  if (!data.session) throw new Error("Please sign in again.");
  return data.session.user.id;
}

const friendly = (fallback: string) => new Error(fallback);
const COPY_LIMIT = "Copied posts can't go above half of this page's posts. Make this one your own line instead.";
const failed = (error: { message?: string } | null, fallback: string) => friendly(error?.message?.includes("fc_copied_limit") ? COPY_LIMIT : fallback);

export async function listPages(): Promise<Page[]> {
  const { data, error } = await sb.from("fc_pages").select("*").order("created_at");
  if (error) throw friendly("We couldn't load your pages.");
  return data as Page[];
}

export async function createPage(name: string, handle: string): Promise<Page> {
  const { data, error } = await sb.from("fc_pages").insert({ name, handle: normHandle(handle) }).select().single();
  if (error) throw friendly("We couldn't add the page.");
  return data as Page;
}

export async function updatePage(id: string, patch: Partial<Page>): Promise<Page> {
  const { data, error } = await sb.from("fc_pages").update(patch).eq("id", id).select().single();
  if (error) throw friendly("We couldn't save the page. Check the fields and try again.");
  return data as Page;
}

export async function deletePage(id: string) {
  const { error } = await sb.from("fc_pages").delete().eq("id", id);
  if (error) throw friendly("We couldn't delete the page.");
}

export function normHandle(h: string) {
  const t = h.trim().replace(/^@+/, "").replace(/\s+/g, "");
  return t ? `@${t}` : "";
}

// Uploads go to <user_id>/<page_id>/..., the only folder storage rules allow.
export async function uploadFile(bucket: "fc_avatars" | "fc_fonts", pageId: string, kind: string, file: File): Promise<string> {
  const ext = (file.name.split(".").pop() || "bin").toLowerCase().replace(/[^a-z0-9]/g, "");
  const path = `${await uid()}/${pageId}/${kind}-${Date.now()}.${ext}`;
  const { error } = await sb.storage.from(bucket).upload(path, file, { contentType: file.type || undefined, upsert: false });
  if (error) throw friendly(bucket === "fc_avatars" ? "That picture didn't upload. Use a PNG, JPG or WebP under 5 MB." : "That font didn't upload. Use a .ttf or .otf under 5 MB.");
  return path;
}

export async function removeFile(bucket: "fc_avatars" | "fc_fonts", path: string | null | undefined) {
  if (path) await sb.storage.from(bucket).remove([path]);
}

export async function fontUrl(path: string): Promise<string | null> {
  const { data } = await sb.storage.from("fc_fonts").createSignedUrl(path, 600);
  return data?.signedUrl || null;
}

export async function listPosts(date: string): Promise<Post[]> {
  const { data, error } = await sb.from("fc_posts").select("*").eq("for_date", date).order("created_at");
  if (error) throw friendly("We couldn't load today's posts.");
  return data as Post[];
}

export async function createPost(pageId: string, quote: string, author: string | null): Promise<Post> {
  const caption = author ? `${quote}\n\n— ${author}` : quote;
  const { data, error } = await sb.from("fc_posts").insert({ page_id: pageId, for_date: today(), quote, author, caption }).select().single();
  if (error) throw failed(error, "We couldn't save the post.");
  return data as Post;
}

export async function updatePost(id: string, patch: Pick<Post, "quote" | "author" | "caption">): Promise<Post> {
  const { data, error } = await sb.from("fc_posts").update(patch).eq("id", id).select().single();
  if (error) throw failed(error, "We couldn't save your changes.");
  return data as Post;
}

export async function deletePost(id: string) {
  const { error } = await sb.from("fc_posts").delete().eq("id", id);
  if (error) throw friendly("We couldn't delete the post.");
}

// Draws the card on the server (fc_render). Retries once after refreshing an expired session token.
export async function renderPost(postId: string, retried = false): Promise<string> {
  const { data, error } = await sb.functions.invoke("fc_render", { body: { post_id: postId }, headers: { "x-forgeos-session": sessionToken() } });
  if (!error && data?.image_url) return data.image_url as string;
  const status = (error as { context?: Response } | null)?.context?.status;
  if (status === 403 && !retried) {
    const ent = await checkMembership();
    if (ent.valid) return renderPost(postId, true);
  }
  throw friendly("The card didn't draw. Try again in a moment.");
}

// Agent actions (fc_agent). Errors come back as plain-language messages.
export async function agent<T = Record<string, unknown>>(action: string, body: Record<string, unknown> = {}, retried = false): Promise<T> {
  const { data, error } = await sb.functions.invoke("fc_agent", { body: { action, ...body }, headers: { "x-forgeos-session": sessionToken() } });
  if (!error) return data as T;
  const res = (error as { context?: Response }).context;
  if (res?.status === 403 && !retried && (await checkMembership()).valid) return agent<T>(action, body, true);
  let message = "Something went wrong. Try again in a moment.";
  try { const j = await res?.clone().json(); if (j?.message) message = j.message; } catch { /* keep default */ }
  throw new Error(message);
}

export async function getSettings(): Promise<Settings | null> {
  const { data } = await sb.from("fc_settings").select("user_id,timezone,gemini_key_hint,queue_rules,dm_notes").maybeSingle();
  return data as Settings | null;
}

// Keeps the user's time zone in step with their phone, so 2 AM / 4 AM jobs run in their own time.
export async function syncTimezone(): Promise<Settings | null> {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  const cur = await getSettings();
  if (!cur) {
    await sb.from("fc_settings").insert({ timezone: tz });
    return getSettings();
  }
  if (cur.timezone !== tz) await sb.from("fc_settings").update({ timezone: tz }).eq("user_id", cur.user_id);
  return { ...cur, timezone: tz };
}

export async function listReferences(pageId?: string): Promise<Reference[]> {
  let q = sb.from("fc_references").select("*").order("created_at");
  if (pageId) q = q.eq("page_id", pageId);
  const { data, error } = await q;
  if (error) throw friendly("We couldn't load the references.");
  return data as Reference[];
}

export async function addReference(pageId: string, raw: string): Promise<Reference> {
  const username = raw.trim().replace(/^https?:\/\/(www\.)?instagram\.com\//, "").replace(/^@/, "").replace(/[/?#].*$/, "").toLowerCase();
  if (!/^[a-z0-9._]{1,30}$/.test(username)) throw friendly("That isn't an Instagram username.");
  const { data, error } = await sb.from("fc_references").insert({ page_id: pageId, username }).select().single();
  if (error) throw friendly(error.code === "23505" ? "That account is already a reference." : "We couldn't add the reference.");
  return data as Reference;
}

export async function removeReference(id: string) {
  const { error } = await sb.from("fc_references").delete().eq("id", id);
  if (error) throw friendly("We couldn't remove the reference.");
}

export async function refAccounts(usernames: string[]): Promise<RefAccount[]> {
  if (!usernames.length) return [];
  const { data } = await sb.from("fc_ref_accounts").select("*").in("username", usernames);
  return (data || []) as RefAccount[];
}

export async function topRefPosts(usernames: string[], limit = 12): Promise<RefPost[]> {
  if (!usernames.length) return [];
  const since = new Date(Date.now() - 60 * 86400000).toISOString();
  const { data } = await sb.from("fc_ref_posts").select("*").in("username", usernames).gte("posted_at", since)
    .order("score", { ascending: false }).limit(limit);
  return (data || []) as RefPost[];
}

export async function listQuotes(pageId: string): Promise<Quote[]> {
  const { data } = await sb.from("fc_quotes").select("*").eq("page_id", pageId).eq("origin", "copied").eq("status", "bank")
    .order("score", { ascending: false }).limit(40);
  return (data || []) as Quote[];
}

export async function skipQuote(id: string) {
  await sb.from("fc_quotes").update({ status: "skipped" }).eq("id", id);
}

export async function pageNotes(pageId: string): Promise<string[]> {
  const { data } = await sb.from("fc_page_notes").select("working").eq("page_id", pageId).maybeSingle();
  return (data?.working as string[]) || [];
}

export async function listIgAccounts(): Promise<IgAccount[]> {
  const { data } = await sb.from("fc_ig_accounts").select("id,page_id,ig_user_id,username,name,picture_url,followers,status").order("username");
  return (data || []) as IgAccount[];
}

export async function markPosted(id: string) {
  const { error } = await sb.from("fc_posts").update({ status: "posted" }).eq("id", id);
  if (error) throw friendly("We couldn't update the post.");
}

export async function unapprove(id: string) {
  const { error } = await sb.from("fc_posts").update({ status: "ready" }).eq("id", id);
  if (error) throw friendly("We couldn't take the approval back.");
}

// Uploads a browser-made mp4 reel so an auto-reels page can post it.
export async function uploadReel(postId: string, blob: Blob) {
  const path = `${await uid()}/${postId}-${Date.now()}.mp4`;
  const { error } = await sb.storage.from("fc_reels").upload(path, blob, { contentType: "video/mp4" });
  if (error) throw friendly("The reel didn't upload.");
  await agent("reel_uploaded", { post_id: postId, path });
}

export async function listQueue(status: QueueItem["status"]): Promise<QueueItem[]> {
  const { data, error } = await sb.from("fc_queue").select("*").eq("status", status)
    .order(status === "new" ? "score" : "acted_at", { ascending: false, nullsFirst: false }).order("created_at", { ascending: false }).limit(100);
  if (error) throw friendly("We couldn't load the queue.");
  return data as QueueItem[];
}

export async function queueCounts(): Promise<{ found: number; sent: number }> {
  const start = new Date(); start.setHours(0, 0, 0, 0);
  const [f, s] = await Promise.all([
    sb.from("fc_queue").select("id", { count: "exact", head: true }).gte("created_at", start.toISOString()),
    sb.from("fc_queue").select("id", { count: "exact", head: true }).eq("status", "sent").gte("acted_at", start.toISOString()),
  ]);
  return { found: f.count || 0, sent: s.count || 0 };
}

export async function setQueue(id: string, patch: Partial<Pick<QueueItem, "status" | "dm_text">>) {
  const body: Record<string, unknown> = { ...patch };
  if (patch.status) body.acted_at = new Date().toISOString();
  const { error } = await sb.from("fc_queue").update(body).eq("id", id);
  if (error) throw friendly("We couldn't update that creator.");
}

export async function saveRules(userId: string, rules: Rules, dmNotes: string) {
  const { error } = await sb.from("fc_settings").update({ queue_rules: rules, dm_notes: dmNotes }).eq("user_id", userId);
  if (error) throw friendly("We couldn't save your rules.");
}

export async function listPostsBetween(from: string, to: string): Promise<Post[]> {
  const { data, error } = await sb.from("fc_posts").select("*").gte("for_date", from).lte("for_date", to).order("for_date").order("created_at");
  if (error) throw friendly("We couldn't load the week.");
  return data as Post[];
}

export async function getLink(pageId: string): Promise<LinkPage | null> {
  const { data } = await sb.from("fc_links").select("*").eq("page_id", pageId).maybeSingle();
  return data as LinkPage | null;
}

export async function saveLink(pageId: string, l: Omit<LinkPage, "id" | "page_id">, id?: string): Promise<LinkPage> {
  const body = { slug: l.slug, title: l.title, bio: l.bio, buttons: l.buttons };
  const q = id ? sb.from("fc_links").update(body).eq("id", id) : sb.from("fc_links").insert({ page_id: pageId, ...body });
  const { data, error } = await q.select().single();
  if (error) throw friendly(error.code === "23505" ? "That link name is taken. Try another." : error.code === "23514" ? "Use 3–40 lowercase letters, numbers or dashes for the link name." : "We couldn't save the link page.");
  return data as LinkPage;
}

export async function linkStats(linkId: string): Promise<{ visits: number; clicks: Record<number, number> }> {
  const since = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
  const { data } = await sb.from("fc_link_stats").select("button,count").eq("link_id", linkId).gte("day", since);
  const out = { visits: 0, clicks: {} as Record<number, number> };
  for (const r of data || []) { if (r.button === -1) out.visits += r.count; else out.clicks[r.button] = (out.clicks[r.button] || 0) + r.count; }
  return out;
}

export async function listTrends(pageId: string): Promise<Trend[]> {
  const since = new Date(Date.now() - 7 * 86400000).toISOString().slice(0, 10);
  const { data } = await sb.from("fc_trends").select("*").eq("page_id", pageId).gte("week_start", since).order("accounts", { ascending: false });
  return (data || []) as Trend[];
}

export async function listTemplates(): Promise<{ pattern: string; why: string | null }[]> {
  const { data } = await sb.from("fc_templates").select("pattern,why").order("strength", { ascending: false }).limit(8);
  return data || [];
}

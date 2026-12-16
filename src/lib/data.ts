import { sb } from "./supabase";
import { sessionToken, checkMembership } from "./auth";

export type FontSetting = { kind: "google"; family: string } | { kind: "upload"; path: string; file?: string } | null;
export type Page = {
  id: string; name: string; handle: string; avatar_path: string | null; theme: string; agent_notes: string;
  name_font: FontSetting; quote_font: FontSetting; card_bg: string; card_text: string; quote_size: number; created_at: string;
  posts_per_day: number; copy_ratio: number; caption_style: string; hashtags: string; gemini_images: boolean; gemini_per_week: number;
};
export type Post = {
  id: string; page_id: string; for_date: string; kind: "card" | "gemini"; quote: string; author: string | null; caption: string;
  status: "ready" | "scheduled" | "posted" | "by_hand"; image_url: string | null; created_at: string; made_by: "hand" | "agent";
};
export type Reference = { id: string; page_id: string; username: string; flag: "quiet" | "dropping" | "not_found" | "personal" | null; created_at: string };
export type RefAccount = { username: string; name: string | null; picture_url: string | null; followers: number | null; status: string; last_post_at: string | null; fetched_at: string | null };
export type RefPost = {
  ig_media_id: string; username: string; permalink: string | null; caption: string | null; media_type: string | null; media_url: string | null;
  likes: number; comments: number; posted_at: string | null; score: number; is_quote: boolean | null; quote: string | null; quote_author: string | null;
};
export type Quote = { id: string; page_id: string | null; text: string; author: string | null; origin: "copied" | "original"; score: number; status: "bank" | "used" | "skipped"; source_url: string | null; created_at: string };
export type Settings = { user_id: string; timezone: string; gemini_key_hint: string | null };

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
  const { data } = await sb.from("fc_settings").select("user_id,timezone,gemini_key_hint").maybeSingle();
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

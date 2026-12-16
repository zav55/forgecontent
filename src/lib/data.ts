import { sb } from "./supabase";
import { sessionToken, checkMembership } from "./auth";

export type FontSetting = { kind: "google"; family: string } | { kind: "upload"; path: string; file?: string } | null;
export type Page = {
  id: string; name: string; handle: string; avatar_path: string | null; theme: string; agent_notes: string;
  name_font: FontSetting; quote_font: FontSetting; card_bg: string; card_text: string; quote_size: number; created_at: string;
};
export type Post = {
  id: string; page_id: string; for_date: string; kind: "card"; quote: string; author: string | null; caption: string;
  status: "ready" | "scheduled" | "posted" | "by_hand"; image_url: string | null; created_at: string;
};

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
  if (error) throw friendly("We couldn't save the post.");
  return data as Post;
}

export async function updatePost(id: string, patch: Pick<Post, "quote" | "author" | "caption">): Promise<Post> {
  const { data, error } = await sb.from("fc_posts").update(patch).eq("id", id).select().single();
  if (error) throw friendly("We couldn't save your changes.");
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

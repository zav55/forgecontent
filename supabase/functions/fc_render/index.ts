// Forge Content — fc_render: draws a post's quote card to PNG in the public fc_posts bucket.
// POST { post_id } with Authorization: Bearer <Supabase access token> and x-forgeos-session. Returns { image_url }.
import { admin } from "../_shared/fc_admin.ts";
import { corsHeaders, json, requireMember } from "../_shared/fc_auth.ts";
import { renderPost } from "../_shared/fc_card.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "post_only" }, 405);
  const who = await requireMember(req, admin);
  if ("error" in who) return json({ error: who.error }, who.status);

  const body = await req.json().catch(() => ({}));
  const postId = String(body?.post_id || "");
  if (!/^[0-9a-f-]{36}$/i.test(postId)) return json({ error: "bad_post_id" }, 400);
  const { data: post } = await admin.from("fc_posts").select("*").eq("id", postId).eq("user_id", who.userId).maybeSingle();
  if (!post || post.kind !== "card") return json({ error: "not_found" }, 404);
  const { data: page } = await admin.from("fc_pages").select("*").eq("id", post.page_id).eq("user_id", who.userId).maybeSingle();
  if (!page) return json({ error: "page_not_found" }, 404);
  try {
    return json({ image_url: await renderPost(admin, post, page) });
  } catch (e) {
    console.error("fc_render failed", e);
    return json({ error: "render_failed" }, 500);
  }
});

// Forge Content — fc_link: the public link page behind each Instagram page's bio link.
// GET ?slug=x        → page data as JSON (counts a visit)
// GET ?slug=x&go=2   → 302 to button 2's address (counts a click)
// Public on purpose (no sign-in); it only reads what the owner put on the link page.
import { admin } from "../_shared/fc_admin.ts";

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info" };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, "content-type": "application/json", "cache-control": "no-store" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const url = new URL(req.url);
  const slug = (url.searchParams.get("slug") || "").toLowerCase();
  if (!/^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/.test(slug)) return json({ error: "not_found" }, 404);
  const { data: link } = await admin.from("fc_links").select("id,title,bio,buttons,page_id").eq("slug", slug).maybeSingle();
  if (!link) return json({ error: "not_found" }, 404);
  const buttons = (Array.isArray(link.buttons) ? link.buttons : []) as { label: string; url: string }[];

  const go = url.searchParams.get("go");
  if (go !== null) {
    const i = Number(go);
    const target = buttons[i]?.url;
    if (!Number.isInteger(i) || !target || !/^https:\/\//.test(target)) return json({ error: "not_found" }, 404);
    await admin.rpc("fc_link_hit", { l: link.id, b: i });
    return new Response(null, { status: 302, headers: { ...cors, location: target, "cache-control": "no-store" } });
  }

  await admin.rpc("fc_link_hit", { l: link.id, b: -1 });
  const { data: page } = await admin.from("fc_pages").select("name,handle,avatar_path").eq("id", link.page_id).single();
  const avatar = page?.avatar_path ? admin.storage.from("fc_avatars").getPublicUrl(page.avatar_path).data.publicUrl : null;
  return json({
    title: link.title || page?.name || "", bio: link.bio, handle: page?.handle || "", name: page?.name || "", avatar,
    buttons: buttons.map((b) => ({ label: String(b.label || "").slice(0, 60) })),
  });
});

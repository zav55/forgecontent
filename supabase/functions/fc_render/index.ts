// Forge Content — fc_render: draws a post's quote card to PNG and saves it to the public fc_posts bucket.
// POST { post_id }  with  Authorization: Bearer <Supabase access token>
//                         x-forgeos-session: <forgeos_session_token from whop-auth / verify-email>
// Returns { image_url }.
//
// Server-side on purpose: phone approval and auto-posting (later phases) need the PNG without the app open.
// Secrets used: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY (built in), SESSION_SIGNING_SECRET (already set for ForgeOS).

import satori from "npm:satori@0.65.0";
import { initWasm, Resvg } from "npm:@resvg/resvg-wasm@2.6.2";
import { createClient } from "npm:@supabase/supabase-js@2.120.1";
import { cardTree } from "./card.ts";
import { corsHeaders, json, requireMember } from "../_shared/fc_auth.ts";

const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false },
});

type Font = { name: string; data: ArrayBuffer; weight: 400 | 700; style: "normal" };
const here = (f: string) => new URL(f, import.meta.url);
const boot = (async () => {
  await initWasm(await Deno.readFile(here("./resvg.wasm")));
  const [regular, bold] = await Promise.all([
    Deno.readFile(here("./fonts/Inter-Regular.ttf")),
    Deno.readFile(here("./fonts/Inter-Bold.ttf")),
  ]);
  return [
    { name: "Inter", data: regular.buffer, weight: 400, style: "normal" },
    { name: "Inter", data: bold.buffer, weight: 700, style: "normal" },
  ] as Font[];
})();

// Page font setting: null = Inter, { kind: "google", family } or { kind: "upload", path } (in fc_fonts).
type FontSetting = { kind: "google"; family: string } | { kind: "upload"; path: string } | null;

async function loadFont(setting: FontSetting, alias: string): Promise<Font[]> {
  if (!setting) return [];
  try {
    if (setting.kind === "upload") {
      const { data, error } = await admin.storage.from("fc_fonts").download(setting.path);
      if (error || !data) return [];
      return [{ name: alias, data: await data.arrayBuffer(), weight: 400, style: "normal" }];
    }
    if (setting.kind === "google" && /^[A-Za-z0-9 ]{1,60}$/.test(setting.family)) {
      // Google Fonts serves .ttf to a client without a browser user agent; satori reads ttf/otf/woff.
      const family = encodeURIComponent(setting.family.trim()).replace(/%20/g, "+");
      let css = await fetch(`https://fonts.googleapis.com/css2?family=${family}:wght@400;700`).then((r) => r.ok ? r.text() : "");
      if (!css) css = await fetch(`https://fonts.googleapis.com/css2?family=${family}`).then((r) => r.ok ? r.text() : "");
      const out: Font[] = [];
      for (const m of css.matchAll(/font-weight:\s*(\d+);[\s\S]*?src:\s*url\(([^)]+)\)/g)) {
        const weight = Number(m[1]) >= 600 ? 700 : 400;
        const r = await fetch(m[2]);
        if (r.ok) out.push({ name: alias, data: await r.arrayBuffer(), weight, style: "normal" });
      }
      return out;
    }
  } catch (_) { /* fall back to Inter */ }
  return [];
}

async function avatarDataUri(path: string | null): Promise<string | null> {
  if (!path) return null;
  const { data, error } = await admin.storage.from("fc_avatars").download(path);
  if (error || !data) return null;
  const bytes = new Uint8Array(await data.arrayBuffer());
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return `data:${data.type || "image/png"};base64,${btoa(bin)}`;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "post_only" }, 405);

  const who = await requireMember(req, admin);
  if ("error" in who) return json({ error: who.error }, who.status);

  const body = await req.json().catch(() => ({}));
  const postId = String(body?.post_id || "");
  if (!/^[0-9a-f-]{36}$/i.test(postId)) return json({ error: "bad_post_id" }, 400);

  const { data: post } = await admin.from("fc_posts").select("*").eq("id", postId).eq("user_id", who.userId).maybeSingle();
  if (!post) return json({ error: "not_found" }, 404);
  const { data: page } = await admin.from("fc_pages").select("*").eq("id", post.page_id).eq("user_id", who.userId).maybeSingle();
  if (!page) return json({ error: "page_not_found" }, 404);

  try {
    const [inter, nameFont, quoteFont, avatar] = await Promise.all([
      boot,
      loadFont(page.name_font, "PageName"),
      loadFont(page.quote_font, "PageQuote"),
      avatarDataUri(page.avatar_path),
    ]);
    const tree = cardTree({
      name: page.name,
      handle: page.handle,
      quote: post.quote,
      author: post.author,
      avatar,
      bg: page.card_bg,
      text: page.card_text,
      quoteSize: page.quote_size,
      nameFont: nameFont.length ? "PageName" : "Inter",
      quoteFont: quoteFont.length ? "PageQuote" : "Inter",
    });
    // deno-lint-ignore no-explicit-any
    const svg = await satori(tree as any, { width: 1080, height: 1350, fonts: [...inter, ...nameFont, ...quoteFont] });
    const png = new Resvg(svg, { fitTo: { mode: "width", value: 1080 } }).render().asPng();

    // New file name per render so phones and Instagram never get a cached old image.
    const path = `${who.userId}/${post.id}-${Date.now()}.png`;
    const up = await admin.storage.from("fc_posts").upload(path, png, { contentType: "image/png", upsert: false });
    if (up.error) throw up.error;
    const image_url = admin.storage.from("fc_posts").getPublicUrl(path).data.publicUrl;
    await admin.from("fc_posts").update({ image_path: path, image_url }).eq("id", post.id);
    if (post.image_path) await admin.storage.from("fc_posts").remove([post.image_path]);
    return json({ image_url });
  } catch (e) {
    console.error("fc_render failed", e);
    return json({ error: "render_failed" }, 500);
  }
});

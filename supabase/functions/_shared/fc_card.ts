// Draws a quote card PNG (satori + resvg-wasm, Inter bundled) and stores it in the public fc_posts bucket.
// Used by fc_render (app) and fc_agent (daily job). Assets live in _shared/fc_assets and must be listed as
// static_files for every function that imports this module (see supabase/config.toml).
import satori from "npm:satori@0.65.0";
import { initWasm, Resvg } from "npm:@resvg/resvg-wasm@2.6.2";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.120.0";
import { cardTree } from "./fc_card_layout.ts";

type Font = { name: string; data: ArrayBuffer; weight: 400 | 700; style: "normal" };
export type FontSetting = { kind: "google"; family: string } | { kind: "upload"; path: string } | null;
export type PageLook = {
  name: string; handle: string; avatar_path: string | null; card_bg: string; card_text: string; quote_size: number;
  name_font: FontSetting; quote_font: FontSetting;
};

// Bundled with the CLI deploy (static_files); a deploy without them fetches the same pinned files.
const FALLBACK: Record<string, string> = {
  "resvg.wasm": "https://cdn.jsdelivr.net/npm/@resvg/resvg-wasm@2.6.2/index_bg.wasm",
  "Inter-Regular.ttf": "https://fonts.gstatic.com/s/inter/v21/UcCO3FwrK3iLTeHuS_nVMrMxCp50SjIw2boKoduKmMEVuLyfMZg.ttf",
  "Inter-Bold.ttf": "https://fonts.gstatic.com/s/inter/v21/UcCO3FwrK3iLTeHuS_nVMrMxCp50SjIw2boKoduKmMEVuFuYMZg.ttf",
};
async function asset(f: string): Promise<Uint8Array> {
  try { return await Deno.readFile(new URL(`./fc_assets/${f}`, import.meta.url)); }
  catch (_) {
    const r = await fetch(FALLBACK[f]);
    if (!r.ok) throw new Error(`asset ${f} unavailable`);
    return new Uint8Array(await r.arrayBuffer());
  }
}
let booted: Promise<Font[]> | null = null;
function boot(): Promise<Font[]> {
  booted ??= (async () => {
    await initWasm(await asset("resvg.wasm"));
    const [regular, bold] = await Promise.all([asset("Inter-Regular.ttf"), asset("Inter-Bold.ttf")]);
    return [
      { name: "Inter", data: regular.buffer as ArrayBuffer, weight: 400, style: "normal" },
      { name: "Inter", data: bold.buffer as ArrayBuffer, weight: 700, style: "normal" },
    ];
  })();
  return booted;
}

async function loadFont(admin: SupabaseClient, setting: FontSetting, alias: string): Promise<Font[]> {
  if (!setting) return [];
  try {
    if (setting.kind === "upload") {
      const { data } = await admin.storage.from("fc_fonts").download(setting.path);
      return data ? [{ name: alias, data: await data.arrayBuffer(), weight: 400, style: "normal" }] : [];
    }
    if (setting.kind === "google" && /^[A-Za-z0-9 ]{1,60}$/.test(setting.family)) {
      // Google Fonts serves .ttf to a client without a browser user agent; satori reads ttf/otf/woff.
      const family = encodeURIComponent(setting.family.trim()).replace(/%20/g, "+");
      let css = await fetch(`https://fonts.googleapis.com/css2?family=${family}:wght@400;700`).then((r) => (r.ok ? r.text() : ""));
      if (!css) css = await fetch(`https://fonts.googleapis.com/css2?family=${family}`).then((r) => (r.ok ? r.text() : ""));
      const out: Font[] = [];
      for (const m of css.matchAll(/font-weight:\s*(\d+);[\s\S]*?src:\s*url\(([^)]+)\)/g)) {
        const r = await fetch(m[2]);
        if (r.ok) out.push({ name: alias, data: await r.arrayBuffer(), weight: Number(m[1]) >= 600 ? 700 : 400, style: "normal" });
      }
      return out;
    }
  } catch (_) { /* fall back to Inter */ }
  return [];
}

export function toBase64(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

async function avatarDataUri(admin: SupabaseClient, path: string | null): Promise<string | null> {
  if (!path) return null;
  const { data } = await admin.storage.from("fc_avatars").download(path);
  if (!data) return null;
  return `data:${data.type || "image/png"};base64,${toBase64(new Uint8Array(await data.arrayBuffer()))}`;
}

// One page's look, loaded once and reused for several cards (e.g. carousel slides).
export async function cardPainter(admin: SupabaseClient, page: PageLook) {
  const [inter, nameFont, quoteFont, avatar] = await Promise.all([
    boot(), loadFont(admin, page.name_font, "PageName"), loadFont(admin, page.quote_font, "PageQuote"), avatarDataUri(admin, page.avatar_path),
  ]);
  const fonts = [...inter, ...nameFont, ...quoteFont];
  return async (quote: string, author: string | null): Promise<Uint8Array> => {
    const tree = cardTree({
      name: page.name, handle: page.handle, quote, author, avatar,
      bg: page.card_bg, text: page.card_text, quoteSize: page.quote_size,
      nameFont: nameFont.length ? "PageName" : "Inter", quoteFont: quoteFont.length ? "PageQuote" : "Inter",
    });
    // deno-lint-ignore no-explicit-any
    const svg = await satori(tree as any, { width: 1080, height: 1350, fonts });
    return new Resvg(svg, { fitTo: { mode: "width", value: 1080 } }).render().asPng();
  };
}

// Stores a PNG under a fresh name (phones and Instagram never see a cached old image) and returns its public URL.
export async function storeImage(admin: SupabaseClient, userId: string, name: string, bytes: Uint8Array, type = "image/png") {
  const ext = type === "image/jpeg" ? "jpg" : "png";
  const path = `${userId}/${name}-${Date.now()}.${ext}`;
  const up = await admin.storage.from("fc_posts").upload(path, bytes, { contentType: type, upsert: false });
  if (up.error) throw up.error;
  return { path, url: admin.storage.from("fc_posts").getPublicUrl(path).data.publicUrl };
}

// Draws a post's card and points the post at it (old image removed).
export async function renderPost(admin: SupabaseClient, post: { id: string; user_id: string; quote: string; author: string | null; image_path: string | null }, page: PageLook) {
  const paint = await cardPainter(admin, page);
  const img = await storeImage(admin, post.user_id, post.id, await paint(post.quote, post.author));
  await admin.from("fc_posts").update({ image_path: img.path, image_url: img.url }).eq("id", post.id);
  if (post.image_path) await admin.storage.from("fc_posts").remove([post.image_path]);
  return img.url;
}

// Text + vision AI for Forge Content.
// 1) Gemini Flash-Lite on the user's OWN key (stored encrypted in fc_settings).
// 2) Automatic fallback: Claude Haiku 5.5 with the ForgeOS ANTHROPIC_API_KEY secret, when the user has no key,
//    the free quota ran out (429), or Gemini fails.
// Every call is logged in fc_usage for the cost meter.
import Anthropic from "npm:@anthropic-ai/sdk@1.20.0";
import { admin } from "./fc_admin.ts";
import { decrypt } from "./fc_crypto.ts";
import { toBase64 } from "./fc_card.ts";

const GEMINI_MODEL = Deno.env.get("FC_GEMINI_MODEL") || "gemini-flash-lite-latest";
const GEMINI_IMAGE_MODEL = Deno.env.get("FC_GEMINI_IMAGE_MODEL") || "gemini-2.5-flash-image";
const CLAUDE_MODEL = "claude-haiku-5-5";
const GEMINI = "https://generativelanguage.googleapis.com/v1beta/models";
// Haiku 5.5 list prices per token (prompts under 100K tokens). Gemini on a free key costs nothing.
const HAIKU_IN = 0.10 / 1e6, HAIKU_OUT = 0.50 / 1e6;
const GEMINI_IMAGE_COST = Number(Deno.env.get("FC_GEMINI_IMAGE_COST") || "0.039"); // per image, estimate

export type Schema = { type: "object"; properties: Record<string, unknown>; required: string[]; additionalProperties: false };
type Img = { mime: string; data: string };

let anthropic: Anthropic | null = null;

export async function logUsage(userId: string, provider: string, task: string, inTok = 0, outTok = 0, cost = 0) {
  await admin.from("fc_usage").insert({ user_id: userId, provider, task, in_tokens: inTok, out_tokens: outTok, cost_usd: cost });
}

async function userGeminiKey(userId: string): Promise<{ key: string; blocked: boolean }> {
  const { data } = await admin.from("fc_settings").select("gemini_key_enc, gemini_blocked_until").eq("user_id", userId).maybeSingle();
  if (!data?.gemini_key_enc) return { key: "", blocked: false };
  const blocked = !!data.gemini_blocked_until && new Date(data.gemini_blocked_until) > new Date();
  return { key: await decrypt(data.gemini_key_enc), blocked };
}

// Free Gemini quotas reset at midnight Pacific time.
function nextPacificMidnight(): string {
  const now = new Date();
  const t = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 8, 5));
  if (t <= now) t.setUTCDate(t.getUTCDate() + 1);
  return t.toISOString();
}

async function fetchImage(url: string): Promise<Img | null> {
  try {
    const r = await fetch(url);
    if (!r.ok) return null;
    const mime = (r.headers.get("content-type") || "image/jpeg").split(";")[0];
    if (!/^image\/(jpeg|png|webp|gif)$/.test(mime)) return null;
    const bytes = new Uint8Array(await r.arrayBuffer());
    if (bytes.length > 4_500_000) return null;
    return { mime, data: toBase64(bytes) };
  } catch (_) {
    return null;
  }
}

function parseJson<T>(text: string): T {
  const m = text.match(/\{[\s\S]*\}/);
  return JSON.parse(m ? m[0] : text) as T;
}

async function viaGemini(key: string, system: string, prompt: string, schema: Schema, images: Img[]) {
  const r = await fetch(`${GEMINI}/${GEMINI_MODEL}:generateContent`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-goog-api-key": key },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: "user", parts: [...images.map((i) => ({ inline_data: { mime_type: i.mime, data: i.data } })), { text: `${prompt}\n\nReply with JSON only, matching this JSON schema:\n${JSON.stringify(schema)}` }] }],
      generationConfig: { responseMimeType: "application/json", maxOutputTokens: 2048 },
    }),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) return { status: r.status, error: String(data?.error?.message || r.status) };
  const text = (data?.candidates?.[0]?.content?.parts || []).map((p: { text?: string }) => p.text || "").join("");
  return { status: 200, text, inTok: data?.usageMetadata?.promptTokenCount || 0, outTok: data?.usageMetadata?.candidatesTokenCount || 0 };
}

async function viaClaude(system: string, prompt: string, schema: Schema, images: Img[]) {
  const apiKey = Deno.env.get("ANTHROPIC_API_KEY");
  if (!apiKey) throw new Error("No AI available: add a Gemini key in Settings (ANTHROPIC_API_KEY fallback is not set).");
  anthropic ??= new Anthropic({ apiKey });
  const msg = await anthropic.messages.create({
    model: CLAUDE_MODEL,
    max_tokens: 4000,
    system,
    output_config: { effort: "low", format: { type: "json_schema", schema } },
    messages: [{
      role: "user",
      content: [
        ...images.map((i) => ({ type: "image" as const, source: { type: "base64" as const, media_type: i.mime as "image/jpeg", data: i.data } })),
        { type: "text" as const, text: prompt },
      ],
    }],
  });
  if (msg.stop_reason === "refusal") throw new Error("The AI declined this request.");
  const text = msg.content.map((b) => (b.type === "text" ? b.text : "")).join("");
  return { text, inTok: msg.usage.input_tokens, outTok: msg.usage.output_tokens };
}

// Ask for JSON. imageUrls are fetched once and sent inline to whichever model answers.
export async function aiJson<T>(userId: string, task: string, opts: { system: string; prompt: string; schema: Schema; imageUrls?: string[] }): Promise<T> {
  const images = (await Promise.all((opts.imageUrls || []).map(fetchImage))).filter((x): x is Img => !!x);
  if (opts.imageUrls?.length && !images.length) throw new Error("image_unavailable");
  const { key, blocked } = await userGeminiKey(userId);
  if (key && !blocked) {
    const g = await viaGemini(key, opts.system, opts.prompt, opts.schema, images);
    if (g.status === 200 && g.text) {
      try {
        const out = parseJson<T>(g.text);
        await logUsage(userId, "gemini", task, g.inTok, g.outTok, 0);
        return out;
      } catch (_) { /* bad JSON: fall through to Claude */ }
    } else if (g.status === 429) {
      await admin.from("fc_settings").update({ gemini_blocked_until: nextPacificMidnight() }).eq("user_id", userId);
    } else {
      console.warn("gemini failed", g.status, g.error);
    }
  }
  const c = await viaClaude(opts.system, opts.prompt, opts.schema, images);
  await logUsage(userId, "claude", task, c.inTok, c.outTok, c.inTok * HAIKU_IN + c.outTok * HAIKU_OUT);
  return parseJson<T>(c.text);
}

// Quick check that a pasted Gemini key works (one tiny request).
export async function testGeminiKey(key: string): Promise<boolean> {
  const g = await viaGemini(key, "Reply with JSON.", 'Return {"ok": true}', { type: "object", properties: { ok: { type: "boolean" } }, required: ["ok"], additionalProperties: false }, []);
  return g.status === 200 || g.status === 429;
}

// Gemini image post: user's own key only (paid per image). Returns PNG/JPEG bytes.
export async function geminiImage(userId: string, prompt: string): Promise<{ bytes: Uint8Array; mime: string }> {
  const { key } = await userGeminiKey(userId);
  if (!key) throw new Error("gemini_key_required");
  const r = await fetch(`${GEMINI}/${GEMINI_IMAGE_MODEL}:generateContent`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-goog-api-key": key },
    body: JSON.stringify({
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      generationConfig: { responseModalities: ["IMAGE"], imageConfig: { aspectRatio: "4:5" } },
    }),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`gemini_image_${r.status}`);
  const part = (data?.candidates?.[0]?.content?.parts || []).find((p: { inlineData?: unknown; inline_data?: unknown }) => p.inlineData || p.inline_data);
  const inline = part?.inlineData || part?.inline_data;
  if (!inline?.data) throw new Error("gemini_image_empty");
  await logUsage(userId, "gemini_image", "image_post", 0, 0, GEMINI_IMAGE_COST);
  return { bytes: Uint8Array.from(atob(inline.data), (c) => c.charCodeAt(0)), mime: inline.mimeType || inline.mime_type || "image/png" };
}

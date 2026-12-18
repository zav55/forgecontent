// Forge Content — fc_agent: the scheduled agent + the app's agent buttons.
//
// Cron (pg_cron → fc_call, header x-fc-cron = FC_CRON_SECRET): { action: "tick" } every hour; the tick fans out
// one call per page so no single run gets long. Times are each user's own time zone:
//   02:00 research refresh · 04:00 make the day's posts  (+ later phases: hourly comments, 03:00 stats, 08:00 notification)
//
// App (Authorization: Bearer <Supabase JWT> + x-forgeos-session): research_page, make_today, new_one, use_quote,
// write_like, set_gemini_key, clear_gemini_key.
import { admin } from "../_shared/fc_admin.ts";
import { corsHeaders, json, requireMember } from "../_shared/fc_auth.ts";
import { encrypt } from "../_shared/fc_crypto.ts";
import { testGeminiKey } from "../_shared/fc_llm.ts";
import { localParts, makeDay, newOne, researchPage, today, useQuote, UserError, writeLike } from "../_shared/fc_agent_core.ts";
import { cronHooks, userActions } from "./hooks.ts";
import { cronSecret } from "../_shared/fc_secrets.ts";

const SELF = `${Deno.env.get("SUPABASE_URL")}/functions/v1/fc_agent`;
const uuid = (v: unknown) => (typeof v === "string" && /^[0-9a-f-]{36}$/i.test(v) ? v : null);

declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void };

async function fire(body: Record<string, unknown>) {
  return fetch(SELF, { method: "POST", headers: { "content-type": "application/json", "x-fc-cron": await cronSecret() }, body: JSON.stringify(body) })
    .then((r) => r.body?.cancel()).catch((e) => console.warn("fan-out failed", e.message));
}

async function tick() {
  const [{ data: pages }, { data: settings }] = await Promise.all([
    admin.from("fc_pages").select("id,user_id"),
    admin.from("fc_settings").select("user_id,timezone,notify_on,notify_hour"),
  ]);
  const byUserSettings = Object.fromEntries((settings || []).map((s) => [s.user_id, s]));
  const jobs: Promise<unknown>[] = [];
  const byUser = new Map<string, string[]>();
  for (const p of pages || []) byUser.set(p.user_id, [...(byUser.get(p.user_id) || []), p.id]);
  for (const [userId, pageIds] of byUser) {
    const st = byUserSettings[userId];
    const local = localParts(st?.timezone || "UTC");
    for (const pageId of pageIds) {
      if (local.hour === 2) jobs.push(fire({ action: "cron_research", user_id: userId, page_id: pageId }));
      if (local.hour === 4) jobs.push(fire({ action: "cron_make", user_id: userId, page_id: pageId, date: local.date }));
    }
    jobs.push(...cronHooks(fire, userId, pageIds, local, { notify_on: !!st?.notify_on, notify_hour: st?.notify_hour ?? 8 }));
  }
  EdgeRuntime.waitUntil(Promise.all(jobs));
  return { fired: jobs.length };
}

async function cron(body: Record<string, unknown>) {
  const userId = uuid(body.user_id), pageId = uuid(body.page_id);
  switch (body.action) {
    case "tick": return tick();
    case "cron_research": return userId && pageId ? researchPage(userId, pageId) : null;
    case "cron_make": return userId && pageId ? makeDay(userId, pageId, String(body.date)) : null;
  }
  const hook = userActions.cron[String(body.action)];
  return hook ? hook(body) : { error: "unknown_action" };
}

async function app(userId: string, body: Record<string, unknown>) {
  const pageId = uuid(body.page_id);
  switch (body.action) {
    case "research_page":
      if (!pageId) throw new UserError("Pick a page.");
      return researchPage(userId, pageId, true);
    case "make_today": {
      const date = await today(userId);
      const { data: pages } = await admin.from("fc_pages").select("id").eq("user_id", userId);
      const ids = pageId ? [pageId] : (pages || []).map((p) => p.id);
      let made = 0;
      for (const id of ids) made += (await makeDay(userId, id, date, { force: true })).made;
      return { made };
    }
    case "new_one": {
      const postId = uuid(body.post_id);
      if (!postId) throw new UserError("Post not found.");
      return { post: await newOne(userId, postId) };
    }
    case "use_quote": {
      const quoteId = uuid(body.quote_id);
      if (!quoteId) throw new UserError("Quote not found.");
      return { post: await useQuote(userId, quoteId) };
    }
    case "write_like":
      if (!pageId || typeof body.text !== "string" || !body.text.trim()) throw new UserError("Nothing to write from.");
      return { post: await writeLike(userId, pageId, body.text) };
    case "set_gemini_key": {
      const key = String(body.key || "").trim();
      // Classic "AIza…" keys and Google's newer "AQ.…" keys; Google itself confirms the key just below.
      if (!/^[A-Za-z0-9_.\-]{20,300}$/.test(key)) throw new UserError("That doesn't look like a Gemini API key.");
      if (!(await testGeminiKey(key))) throw new UserError("Google didn't accept that key. Check it and try again.");
      await admin.from("fc_settings").upsert({ user_id: userId, gemini_key_enc: await encrypt(key), gemini_key_hint: key.slice(-4), gemini_blocked_until: null });
      return { ok: true, hint: key.slice(-4) };
    }
    case "clear_gemini_key":
      await admin.from("fc_settings").update({ gemini_key_enc: null, gemini_key_hint: null }).eq("user_id", userId);
      await admin.from("fc_pages").update({ gemini_images: false }).eq("user_id", userId);
      return { ok: true };
  }
  const hook = userActions.app[String(body.action)];
  if (!hook) throw new UserError("Unknown action.");
  return hook(userId, body);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "post_only" }, 405);
  const body = await req.json().catch(() => ({}));
  try {
    const cronHeader = req.headers.get("x-fc-cron");
    if (cronHeader) {
      const expected = await cronSecret();
      if (!expected || cronHeader !== expected) return json({ error: "forbidden" }, 403);
      return json(await cron(body) ?? { ok: true });
    }
    const who = await requireMember(req, admin);
    if ("error" in who) return json({ error: who.error }, who.status);
    return json(await app(who.userId, body));
  } catch (e) {
    if (e instanceof UserError) return json({ error: "user", message: e.message }, 400);
    console.error("fc_agent failed", body?.action, e);
    return json({ error: "failed", message: "Something went wrong. Try again in a moment." }, 500);
  }
});

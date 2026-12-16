// Phase 5 (after launch): week planner, carousels, best time, starter kit, trend alert, community templates.
import { admin } from "./fc_admin.ts";
import { cardPainter, storeImage } from "./fc_card.ts";
import { aiJson, type Schema } from "./fc_llm.ts";
import { localParts, userTz, UserError, writeCaptions, writeOriginals } from "./fc_agent_core.ts";

const DAY = 86_400_000;
const addDays = (date: string, n: number) => new Date(Date.parse(date + "T00:00:00Z") + n * DAY).toISOString().slice(0, 10);

// ── #5 Week planner ── dates for "next week" (tomorrow … +7).
export async function nextWeekDates(userId: string): Promise<string[]> {
  const today = localParts(await userTz(userId)).date;
  return Array.from({ length: 7 }, (_, i) => addDays(today, i + 1));
}

export async function weekPosts(userId: string) {
  const dates = await nextWeekDates(userId);
  const { data } = await admin.from("fc_posts").select("id").eq("user_id", userId).eq("status", "ready")
    .gte("for_date", dates[0]).lte("for_date", dates[6]).not("image_url", "is", null);
  return (data || []).map((p) => p.id);
}

// ── #6 Carousel: "5 lessons from …" in the same plain card style (title slide + 5 lessons).
const CAROUSEL_SCHEMA: Schema = {
  type: "object",
  properties: { title: { type: "string" }, lessons: { type: "array", items: { type: "string" } } },
  required: ["title", "lessons"], additionalProperties: false,
};

export async function makeCarousel(userId: string, pageId: string, topic: string) {
  const { data: page } = await admin.from("fc_pages").select("*").eq("id", pageId).eq("user_id", userId).maybeSingle();
  if (!page) throw new UserError("Page not found.");
  const out = await aiJson<{ title: string; lessons: string[] }>(userId, "carousel", {
    system: "You write Instagram carousel posts for a quote page: a short title slide, then lessons of one or two plain sentences each. Original wording only.",
    prompt: `Page theme: ${page.theme || "(not set)"}. ${page.agent_notes ? `Owner's notes: ${page.agent_notes}` : ""}\n` +
      `Write a carousel titled like "5 lessons from ${topic.slice(0, 120)}": a title (max 8 words) and exactly 5 lessons (max 30 words each).`,
    schema: CAROUSEL_SCHEMA,
  });
  const lessons = (out.lessons || []).map((l) => l.trim()).filter(Boolean).slice(0, 5);
  if (!out.title || lessons.length < 3) throw new UserError("Couldn't write the carousel. Try another topic.");
  const slides = [out.title.trim(), ...lessons.map((l, i) => `${i + 1}. ${l}`)];
  const date = localParts(await userTz(userId)).date;
  const [caption] = await writeCaptions(userId, page, [{ quote: `${slides[0]}\n${lessons.join("\n")}`, author: null }]);
  const { data: post, error } = await admin.from("fc_posts").insert({
    user_id: userId, page_id: pageId, for_date: date, kind: "carousel", quote: slides[0], author: null, caption, slides, made_by: "agent",
  }).select().single();
  if (error || !post) throw new UserError("Couldn't save the carousel.");
  const paint = await cardPainter(admin, page);
  const urls: string[] = [], paths: string[] = [];
  for (let i = 0; i < slides.length; i++) {
    const img = await storeImage(admin, userId, `${post.id}-s${i + 1}`, await paint(slides[i], null));
    urls.push(img.url); paths.push(img.path);
  }
  await admin.from("fc_posts").update({ slide_urls: urls, slide_paths: paths, image_url: urls[0], image_path: paths[0] }).eq("id", post.id);
  const { data: fresh } = await admin.from("fc_posts").select("*").eq("id", post.id).single();
  return fresh;
}

// ── #13 Best time to post: the hour (local) with the highest average reach, from 2+ posts at that hour.
export async function updateBestTime(userId: string, pageId: string) {
  const tz = await userTz(userId);
  const { data } = await admin.from("fc_post_stats").select("reach, fc_posts!inner(posted_at)").eq("page_id", pageId)
    .gte("fc_posts.posted_at", new Date(Date.now() - 60 * DAY).toISOString());
  const byHour = new Map<number, number[]>();
  // deno-lint-ignore no-explicit-any
  for (const r of (data || []) as any[]) {
    if (!r.fc_posts?.posted_at) continue;
    const h = localParts(tz, new Date(r.fc_posts.posted_at)).hour;
    byHour.set(h, [...(byHour.get(h) || []), r.reach || 0]);
  }
  let best: { h: number; avg: number } | null = null;
  for (const [h, xs] of byHour) {
    if (xs.length < 2) continue;
    const avg = xs.reduce((a, b) => a + b, 0) / xs.length;
    if (!best || avg > best.avg) best = { h, avg };
  }
  if (best) await admin.from("fc_pages").update({ best_time: `${String(best.h).padStart(2, "0")}:00` }).eq("id", pageId);
  return best;
}

// ── #14 Starter kit: a bio + 3 posts to pin, so a new page looks real before its first DM.
const KIT_SCHEMA: Schema = {
  type: "object", properties: { bio: { type: "string" } }, required: ["bio"], additionalProperties: false,
};

export async function starterKit(userId: string, pageId: string) {
  const { data: page } = await admin.from("fc_pages").select("*").eq("id", pageId).eq("user_id", userId).maybeSingle();
  if (!page) throw new UserError("Page not found.");
  const kit = await aiJson<{ bio: string }>(userId, "starter_bio", {
    system: "You write Instagram bios: max 150 characters, plain words, what the page gives the reader, no hashtags, no emojis unless asked.",
    prompt: `Page "${page.name}" (${page.handle}). Theme: ${page.theme || "(not set)"}. ${page.agent_notes ? `Notes: ${page.agent_notes}` : ""}`,
    schema: KIT_SCHEMA,
  });
  const lines = await writeOriginals(userId, page, 3);
  const date = localParts(await userTz(userId)).date;
  const captions = await writeCaptions(userId, page, lines.map((quote) => ({ quote, author: null })));
  const { renderPost } = await import("./fc_card.ts");
  for (let i = 0; i < lines.length; i++) {
    const { data: post } = await admin.from("fc_posts").insert({
      user_id: userId, page_id: pageId, for_date: date, kind: "card", quote: lines[i], author: null, caption: captions[i], made_by: "agent", pin: true,
    }).select().single();
    if (post) await renderPost(admin, post, page);
  }
  const bio = (kit.bio || "").trim().slice(0, 150);
  await admin.from("fc_pages").update({ starter_bio: bio }).eq("id", pageId);
  return { bio, posts: lines.length };
}

// ── #7 Trend alert: topics rising across 2+ reference accounts this week (once a week per page).
const TRENDS_SCHEMA: Schema = {
  type: "object",
  properties: {
    trends: {
      type: "array",
      items: {
        type: "object",
        properties: { topic: { type: "string" }, accounts: { type: "integer" }, note: { type: "string" } },
        required: ["topic", "accounts", "note"], additionalProperties: false,
      },
    },
  },
  required: ["trends"], additionalProperties: false,
};

export async function detectTrends(userId: string, pageId: string) {
  const today = localParts(await userTz(userId)).date;
  const weekStart = addDays(today, -6);
  const { data: last } = await admin.from("fc_trends").select("week_start").eq("page_id", pageId).order("week_start", { ascending: false }).limit(1).maybeSingle();
  if (last && last.week_start >= weekStart) return { skipped: "fresh" };
  const { data: refs } = await admin.from("fc_references").select("username").eq("page_id", pageId);
  if (!refs || refs.length < 2) return { skipped: "few_references" };
  const { data: posts } = await admin.from("fc_ref_posts").select("username,caption,quote,posted_at,score").in("username", refs.map((r) => r.username))
    .gte("posted_at", new Date(Date.now() - 28 * DAY).toISOString()).order("posted_at", { ascending: false }).limit(120);
  if (!posts || posts.length < 8) return { skipped: "few_posts" };
  const recentCut = new Date(Date.now() - 7 * DAY).toISOString();
  const fmt = (p: { username: string; quote: string | null; caption: string | null; score: number }) => `@${p.username} (${Number(p.score).toFixed(1)}×): ${(p.quote || p.caption || "").slice(0, 160).replace(/\s+/g, " ")}`;
  const out = await aiJson<{ trends: { topic: string; accounts: number; note: string }[] }>(userId, "trends", {
    system: "You spot topics that are rising across several Instagram accounts. Only report a topic if at least 2 different accounts posted about it in the last 7 days and it is more common than before.",
    prompt: `Last 7 days:\n${posts.filter((p) => (p.posted_at || "") >= recentCut).map(fmt).join("\n")}\n\nThe 3 weeks before:\n${posts.filter((p) => (p.posted_at || "") < recentCut).map(fmt).join("\n")}\n\n` +
      `Return up to 3 rising topics (short, 2–5 words), how many different accounts posted on each this week, and a one-line note. Return an empty list if nothing is clearly rising.`,
    schema: TRENDS_SCHEMA,
  });
  const rows = (out.trends || []).filter((t) => t.topic && t.accounts >= 2).slice(0, 3)
    .map((t) => ({ user_id: userId, page_id: pageId, topic: t.topic.slice(0, 80), accounts: t.accounts, note: (t.note || "").slice(0, 200), week_start: weekStart }));
  if (rows.length) await admin.from("fc_trends").insert(rows);
  return { trends: rows.length };
}

// The newest unused trend for a page this week (used for one priority original post).
export async function takeTrend(pageId: string): Promise<string | null> {
  const { data } = await admin.from("fc_trends").select("id,topic").eq("page_id", pageId).eq("used", false)
    .gte("week_start", new Date(Date.now() - 7 * DAY).toISOString().slice(0, 10)).order("accounts", { ascending: false }).limit(1).maybeSingle();
  if (!data) return null;
  await admin.from("fc_trends").update({ used: true }).eq("id", data.id);
  return data.topic;
}

// ── #9 Proven templates from the whole community (only once 50+ members have pages).
// Shapes only: no quotes, names or handles leave anyone's account.
const TEMPLATES_SCHEMA: Schema = {
  type: "object",
  properties: {
    patterns: {
      type: "array",
      items: { type: "object", properties: { pattern: { type: "string" }, why: { type: "string" } }, required: ["pattern", "why"], additionalProperties: false },
    },
  },
  required: ["patterns"], additionalProperties: false,
};
export const COMMUNITY_MIN = 50;

export async function refreshTemplates() {
  const { data: pages } = await admin.from("fc_pages").select("user_id");
  const members = new Set((pages || []).map((p) => p.user_id)).size;
  if (members < COMMUNITY_MIN) return { skipped: `only ${members} members` };
  const { data: stats } = await admin.from("fc_post_stats").select("reach, page_id, fc_posts!inner(quote,author,posted_at,user_id)")
    .is("fc_posts.author", null).gte("fc_posts.posted_at", new Date(Date.now() - 30 * DAY).toISOString()).order("reach", { ascending: false }).limit(300);
  // deno-lint-ignore no-explicit-any
  const rows = (stats || []) as any[];
  if (rows.length < 30) return { skipped: "not enough results" };
  const top = rows.slice(0, Math.max(15, Math.floor(rows.length * 0.1)));
  const ownerOf = top[0].fc_posts.user_id;
  const out = await aiJson<{ patterns: { pattern: string; why: string }[] }>(ownerOf, "community_templates", {
    system: "You turn high-performing lines into reusable sentence shapes. Output shapes with placeholders (X, Y, Z) only: never copy wording, names, numbers or brands.",
    prompt: `Top-performing original lines this month:\n${top.map((r) => `- ${r.fc_posts.quote}`).join("\n")}\n\nReturn 5 to 8 shapes (e.g. "X isn't Y. It's Z.") and why each works (one short line).`,
    schema: TEMPLATES_SCHEMA,
  });
  const weekStart = new Date(Date.now() - 6 * DAY).toISOString().slice(0, 10);
  const items = (out.patterns || []).filter((p) => p.pattern && /[XYZ]/.test(p.pattern)).slice(0, 8)
    .map((p, i) => ({ pattern: p.pattern.slice(0, 200), why: (p.why || "").slice(0, 200), strength: 8 - i, week_start: weekStart }));
  if (items.length) {
    await admin.from("fc_templates").delete().lt("week_start", weekStart);
    await admin.from("fc_templates").insert(items);
  }
  return { templates: items.length, members };
}

export async function communityTemplates(): Promise<string[]> {
  const { data } = await admin.from("fc_templates").select("pattern").order("week_start", { ascending: false }).order("strength", { ascending: false }).limit(5);
  return (data || []).map((d) => d.pattern);
}

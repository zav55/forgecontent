// The Forge Content agent: research reference accounts, read their best quotes into the bank, write original
// lines, captions, and make each page's posts for a day. Called by fc_agent (cron + app actions).
import { admin } from "./fc_admin.ts";
import { renderPost, storeImage } from "./fc_card.ts";
import { aiJson, geminiImage, type Schema } from "./fc_llm.ts";
import { businessDiscovery, igAccountFor, type DiscoveredMedia } from "./fc_ig.ts";

const DAY = 86_400_000;
const REFRESH_MS = 2.5 * DAY;       // each reference is pulled every 2–3 days
const QUIET_MS = 14 * DAY;          // no post for 2+ weeks → flag "quiet"
const READS_PER_RUN = 8;            // quote reads per page per research run

// deno-lint-ignore no-explicit-any
type Row = any;

export const norm = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, "");
const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : 0;
};

export function localParts(tz: string, at = new Date()) {
  let zone = tz;
  try { new Intl.DateTimeFormat("en-US", { timeZone: tz }); } catch { zone = "UTC"; }
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", {
    timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hour12: false, weekday: "short",
  }).formatToParts(at).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour) % 24, weekday: String(p.weekday) };
}
export async function userTz(userId: string): Promise<string> {
  const { data } = await admin.from("fc_settings").select("timezone").eq("user_id", userId).maybeSingle();
  return data?.timezone || "UTC";
}
const addDays = (date: string, n: number) => new Date(Date.parse(date + "T00:00:00Z") + n * DAY).toISOString().slice(0, 10);

async function getPage(userId: string, pageId: string): Promise<Row> {
  const { data } = await admin.from("fc_pages").select("*").eq("id", pageId).eq("user_id", userId).maybeSingle();
  if (!data) throw new UserError("Page not found.");
  return data;
}

export { UserError } from "./fc_errors.ts";
import { UserError } from "./fc_errors.ts";

// ───────────────────────── research ─────────────────────────

function scorePosts(followers: number, media: DiscoveredMedia[]) {
  const rate = (m: DiscoveredMedia) => ((m.like_count || 0) + 3 * (m.comments_count || 0)) / Math.max(followers, 1);
  const med = median(media.map(rate)) || 1e-9;
  return media.map((m) => ({ m, score: rate(m) / med }));
}

// Pulls one reference account through Business Discovery unless the shared cache is fresh.
async function refreshReference(acct: Awaited<ReturnType<typeof igAccountFor>>, username: string, force: boolean) {
  const { data: cached } = await admin.from("fc_ref_accounts").select("*").eq("username", username).maybeSingle();
  const age = cached?.fetched_at ? Date.now() - Date.parse(cached.fetched_at) : Infinity;
  if (age < (force ? 6 * 3600_000 : REFRESH_MS) || !acct) return cached;

  const d = await businessDiscovery(acct, username);
  const now = new Date().toISOString();
  if (!d) {
    await admin.from("fc_ref_accounts").upsert({ username, status: "not_found", fetched_at: now });
    await admin.from("fc_references").update({ flag: "not_found" }).eq("username", username);
    return null;
  }
  const media = d.media?.data || [];
  const followers = d.followers_count || 0;
  const lastPost = media[0]?.timestamp || null;
  await admin.from("fc_ref_accounts").upsert({
    username, ig_user_id: d.id, name: d.name || d.username, picture_url: d.profile_picture_url || null,
    followers, status: "ok", last_post_at: lastPost, fetched_at: now,
  });
  const scored = scorePosts(followers, media);
  if (scored.length) {
    // Only metric columns: quote-reading results already stored stay as they are.
    await admin.from("fc_ref_posts").upsert(scored.map(({ m, score }) => ({
      ig_media_id: m.id, username, permalink: m.permalink || null, caption: (m.caption || "").slice(0, 2200),
      media_type: m.media_type || null, media_url: m.media_type === "VIDEO" ? m.thumbnail_url || null : m.media_url || null,
      likes: m.like_count || 0, comments: m.comments_count || 0, posted_at: m.timestamp || null, score: Number(score.toFixed(3)),
    })));
  }
  // Flags the user sees on the References tab (the agent never swaps a reference by itself).
  let flag: string | null = null;
  if (!lastPost || Date.now() - Date.parse(lastPost) > QUIET_MS) flag = "quiet";
  else if (media.length >= 10) {
    const rates = media.map((m) => ((m.like_count || 0) + 3 * (m.comments_count || 0)) / Math.max(followers, 1));
    if (median(rates.slice(0, 5)) < 0.4 * median(rates.slice(5))) flag = "dropping";
  }
  await admin.from("fc_references").update({ flag }).eq("username", username);
  return { username, followers, name: d.name };
}

const READ_SCHEMA: Schema = {
  type: "object",
  properties: {
    is_quote: { type: "boolean" },
    quote: { type: "string" },
    author: { type: "string" },
  },
  required: ["is_quote", "quote", "author"],
  additionalProperties: false,
};

async function readQuote(userId: string, post: Row, accountName: string) {
  const prompt = `Instagram post by @${post.username} (${accountName}).\nCaption:\n${(post.caption || "").slice(0, 1200)}\n\n` +
    `Is the main content of this post a quote or a short text line (tweet-style card, quote card, or a line in the caption)? ` +
    `If yes, return the exact wording of that line (join broken lines, keep the words) and the person it is credited to on the post ` +
    `(empty string if no one is named). If it is not a quote post, set is_quote false and leave the other fields empty.`;
  try {
    const out = await aiJson<{ is_quote: boolean; quote: string; author: string }>(userId, "read_quote", {
      system: "You read Instagram posts and extract quote text exactly. Never invent text.",
      prompt, schema: READ_SCHEMA, imageUrls: post.media_url ? [post.media_url] : [],
    });
    const quote = (out.quote || "").trim().replace(/^["“”']+|["“”']+$/g, "").slice(0, 600);
    await admin.from("fc_ref_posts").update({
      read_at: new Date().toISOString(), is_quote: !!out.is_quote && quote.length > 5,
      quote: quote || null, quote_author: (out.author || "").trim().slice(0, 80) || null,
    }).eq("ig_media_id", post.ig_media_id);
  } catch (e) {
    if ((e as Error).message === "image_unavailable") {
      await admin.from("fc_ref_posts").update({ read_at: new Date().toISOString(), is_quote: false }).eq("ig_media_id", post.ig_media_id);
    } else throw e;
  }
}

const WORKING_SCHEMA: Schema = {
  type: "object", properties: { points: { type: "array", items: { type: "string" } } }, required: ["points"], additionalProperties: false,
};

export async function researchPage(userId: string, pageId: string, force = false) {
  const page = await getPage(userId, pageId);
  const { data: refs } = await admin.from("fc_references").select("username").eq("page_id", pageId);
  if (!refs?.length) return { ok: false, reason: "no_references" };
  const acct = await igAccountFor(userId, pageId);
  if (!acct) return { ok: false, reason: "needs_instagram" };

  const names: Record<string, string> = {};
  for (const r of refs) {
    try {
      const info = await refreshReference(acct, r.username, force);
      if (info) names[r.username] = info.name || r.username;
    } catch (e) {
      console.warn("research failed for", r.username, (e as Error).message);
    }
  }
  const usernames = refs.map((r) => r.username);

  // Read the best unread outliers from the last 120 days.
  const since = new Date(Date.now() - 120 * DAY).toISOString();
  const { data: unread } = await admin.from("fc_ref_posts").select("*").in("username", usernames).is("read_at", null)
    .gte("posted_at", since).gte("score", 1.3).order("score", { ascending: false }).limit(READS_PER_RUN);
  for (const p of unread || []) await readQuote(userId, p, names[p.username] || p.username);

  // Fill this page's bank with copied quotes (credited). The unique (user, norm) key stops repeats across pages.
  const { data: quotes } = await admin.from("fc_ref_posts").select("*").in("username", usernames).eq("is_quote", true)
    .order("score", { ascending: false }).limit(60);
  const { data: accts } = await admin.from("fc_ref_accounts").select("username,name").in("username", usernames);
  const display = Object.fromEntries((accts || []).map((a) => [a.username, a.name || `@${a.username}`]));
  const rows = (quotes || []).filter((q) => q.quote).map((q) => ({
    user_id: userId, page_id: pageId, text: q.quote, norm: norm(q.quote), origin: "copied",
    author: q.quote_author || display[q.username] || `@${q.username}`, source_username: q.username,
    source_url: q.permalink, score: q.score,
  })).filter((r) => r.norm.length > 5);
  if (rows.length) await admin.from("fc_quotes").upsert(rows, { onConflict: "user_id,norm", ignoreDuplicates: true });

  // "What's working": three short points from the top posts.
  const { data: top } = await admin.from("fc_ref_posts").select("caption,quote,likes,comments,score,media_type")
    .in("username", usernames).gte("posted_at", new Date(Date.now() - 45 * DAY).toISOString()).order("score", { ascending: false }).limit(12);
  if (top?.length) {
    try {
      const out = await aiJson<{ points: string[] }>(userId, "whats_working", {
        system: "You explain, in plain words, what kind of Instagram posts perform. Be concrete and short.",
        prompt: `Page theme: ${page.theme || "(not set)"}\nTop posts from the reference accounts (best first):\n` +
          top.map((t, i) => `${i + 1}. ${(t.quote || t.caption || "").slice(0, 220).replace(/\s+/g, " ")} — ${t.likes} likes, ${t.comments} comments, ${Number(t.score).toFixed(1)}× usual`).join("\n") +
          `\n\nGive 3 short points (max 18 words each) on what is working: topics, length, tone, format.`,
        schema: WORKING_SCHEMA,
      });
      await admin.from("fc_page_notes").upsert({ page_id: pageId, user_id: userId, working: (out.points || []).slice(0, 3), updated_at: new Date().toISOString() });
    } catch (e) { console.warn("whats_working failed", (e as Error).message); }
  }
  await import("./fc_roadmap.ts").then((m) => m.detectTrends(userId, pageId)).catch((e) => console.warn("trends failed", e.message));
  await admin.from("fc_runs").upsert({ user_id: userId, page_id: pageId, for_date: new Date().toISOString().slice(0, 10), kind: "research" });
  return { ok: true };
}

// ───────────────────────── writing ─────────────────────────

const LINES_SCHEMA: Schema = {
  type: "object", properties: { lines: { type: "array", items: { type: "string" } } }, required: ["lines"], additionalProperties: false,
};

async function inspiration(pageId: string): Promise<string[]> {
  const { data: refs } = await admin.from("fc_references").select("username").eq("page_id", pageId);
  if (!refs?.length) return [];
  const { data } = await admin.from("fc_ref_posts").select("quote").in("username", refs.map((r) => r.username)).eq("is_quote", true)
    .order("score", { ascending: false }).limit(8);
  return (data || []).map((d) => d.quote).filter(Boolean);
}

// The page's own best posts (by reach) — the agent leans toward what already works for this page.
async function ownBest(pageId: string): Promise<string[]> {
  const { data } = await admin.from("fc_post_stats").select("reach, fc_posts!inner(quote,page_id)").eq("fc_posts.page_id", pageId)
    .order("reach", { ascending: false }).limit(5);
  // deno-lint-ignore no-explicit-any
  return (data || []).map((d: any) => d.fc_posts?.quote).filter(Boolean);
}

export async function writeOriginals(userId: string, page: Row, count: number, likeThis?: string, topic?: string): Promise<string[]> {
  const [examples, best, { data: recent }, shapes] = await Promise.all([
    inspiration(page.id), ownBest(page.id).catch(() => [] as string[]),
    admin.from("fc_posts").select("quote").eq("page_id", page.id).order("created_at", { ascending: false }).limit(30),
    import("./fc_roadmap.ts").then((m) => m.communityTemplates()).catch(() => [] as string[]),
  ]);
  const out = await aiJson<{ lines: string[] }>(userId, "write_original", {
    system: "You write short original lines for an Instagram quote page: one to three sentences, plain everyday words, " +
      "no hashtags, no emojis, no quotation marks, no author names. Every line must be new: never copy or lightly reword an example.",
    prompt: [
      `Page: ${page.name}. Theme: ${page.theme || "(not set)"}.`,
      page.agent_notes ? `Notes from the owner (follow them): ${page.agent_notes}` : "",
      topic ? `Write about this rising topic: ${topic}` : "",
      likeThis ? `Write on the same idea as this line, in completely different words:\n${likeThis}` : "",
      examples.length ? `Lines that perform well in this niche (for style only, do not reuse):\n- ${examples.join("\n- ")}` : "",
      best.length ? `This page's own best posts (do more like these, without repeating them):\n- ${best.join("\n- ")}` : "",
      shapes.length ? `Line shapes that work across the community (structure only, fill with your own words):\n- ${shapes.join("\n- ")}` : "",
      recent?.length ? `Already posted on this page (do not repeat ideas):\n- ${recent.map((r) => r.quote).join("\n- ")}` : "",
      `Write ${count} new line${count > 1 ? "s" : ""}.`,
    ].filter(Boolean).join("\n\n"),
    schema: LINES_SCHEMA,
  });
  return (out.lines || []).map((l) => l.trim().replace(/^["“”']+|["“”']+$/g, "")).filter((l) => l.length > 5 && l.length <= 600).slice(0, count);
}

const CAPTIONS_SCHEMA: Schema = {
  type: "object",
  properties: {
    captions: {
      type: "array",
      items: {
        type: "object",
        properties: { caption: { type: "string" }, hashtags: { type: "array", items: { type: "string" } } },
        required: ["caption", "hashtags"], additionalProperties: false,
      },
    },
  },
  required: ["captions"], additionalProperties: false,
};

export async function writeCaptions(userId: string, page: Row, items: { quote: string; author: string | null }[]): Promise<string[]> {
  const own = (page.hashtags || "").split(/[\s,]+/).filter((h: string) => h).map((h: string) => (h.startsWith("#") ? h : `#${h}`)).slice(0, 30);
  let caps: { caption: string; hashtags: string[] }[] = [];
  try {
    const out = await aiJson<{ captions: { caption: string; hashtags: string[] }[] }>(userId, "captions", {
      system: "You write short Instagram captions for quote posts: one or two sentences that add to the quote, then a soft question or nudge. No emojis unless the style asks for them.",
      prompt: `Page: ${page.name}. Theme: ${page.theme || "(not set)"}.\n` +
        (page.caption_style ? `Caption style: ${page.caption_style}\n` : "") +
        (own.length ? "Hashtags are provided by the owner: return an empty hashtags list.\n" : "Suggest 5 niche hashtags for each.\n") +
        `Posts, in order:\n${items.map((it, i) => `${i + 1}. ${it.quote}`).join("\n")}\n\nReturn one caption per post, same order.`,
      schema: CAPTIONS_SCHEMA,
    });
    caps = out.captions || [];
  } catch (e) { console.warn("captions failed", (e as Error).message); }
  return items.map((it, i) => {
    const c = caps[i] || { caption: "", hashtags: [] };
    const tags = own.length ? own : (c.hashtags || []).map((h) => (h.startsWith("#") ? h : `#${h}`)).slice(0, 8);
    return [c.caption.trim(), it.author ? `Quote: ${it.author}` : "", tags.join(" ")].filter(Boolean).join("\n\n").slice(0, 2200);
  });
}

// ───────────────────────── making posts ─────────────────────────

// Copied posts may never pass half of a page's posts in the last 30 days (the database enforces it too).
async function mix(pageId: string, date: string) {
  const { data } = await admin.from("fc_posts").select("author,kind,for_date").eq("page_id", pageId)
    .gte("for_date", addDays(date, -29)).lte("for_date", date);
  const total = data?.length || 0;
  const copied = (data || []).filter((p) => p.author).length;
  return { total, copied };
}

async function strongPage(pageId: string): Promise<boolean> {
  // Reach this week above the page's 2-week average → post twice and lead with the best quotes.
  const { data } = await admin.from("fc_page_days").select("day,reach").eq("page_id", pageId).order("day", { ascending: false }).limit(21);
  if (!data || data.length < 14) return false;
  const last7 = data.slice(0, 7).reduce((s, d) => s + (d.reach || 0), 0) / 7;
  const prior14 = data.slice(7, 21).reduce((s, d) => s + (d.reach || 0), 0) / Math.max(1, data.slice(7, 21).length);
  return prior14 > 0 && last7 > prior14;
}

async function newPage(pageId: string): Promise<boolean> {
  // Slow ramp: a page connected less than 14 days ago posts once a day with at most 30% copied.
  const { data } = await admin.from("fc_ig_accounts").select("connected_at").eq("page_id", pageId).maybeSingle();
  return !!data && Date.now() - Date.parse(data.connected_at) < 14 * DAY;
}

type Slot = { kind: "card" | "gemini"; quote: string; author: string | null; quote_id: string | null };

async function nextBankQuotes(pageId: string, n: number, exclude: string[] = []) {
  if (n <= 0) return [];
  let q = admin.from("fc_quotes").select("*").eq("page_id", pageId).eq("status", "bank").eq("origin", "copied")
    .order("score", { ascending: false }).limit(n + exclude.length);
  if (exclude.length) q = q.not("id", "in", `(${exclude.join(",")})`);
  const { data } = await q;
  return (data || []).slice(0, n);
}

async function saveOriginal(userId: string, pageId: string, text: string): Promise<string | null> {
  const { data } = await admin.from("fc_quotes").upsert(
    { user_id: userId, page_id: pageId, text, norm: norm(text), origin: "original", status: "used" },
    { onConflict: "user_id,norm", ignoreDuplicates: true },
  ).select("id").maybeSingle();
  return data?.id || null;
}

async function insertPosts(userId: string, page: Row, date: string, slots: Slot[]) {
  const captions = await writeCaptions(userId, page, slots);
  const made: Row[] = [];
  for (let i = 0; i < slots.length; i++) {
    const s = slots[i];
    const { data: post, error } = await admin.from("fc_posts").insert({
      user_id: userId, page_id: page.id, for_date: date, kind: s.kind, quote: s.quote, author: s.author,
      caption: captions[i], quote_id: s.quote_id, made_by: "agent",
    }).select().single();
    if (error) { console.warn("insert post failed", error.message); continue; }
    if (s.quote_id) await admin.from("fc_quotes").update({ status: "used", used_post_id: post.id }).eq("id", s.quote_id);
    try {
      if (s.kind === "gemini") await drawGemini(userId, page, post);
      else await renderPost(admin, post, page);
    } catch (e) { console.warn("draw failed", (e as Error).message); }
    made.push(post);
  }
  return made;
}

async function drawGemini(userId: string, page: Row, post: Row) {
  const prompt = `Illustrated Instagram quote post, portrait 4:5. Bold, readable title text: "${post.quote}". ` +
    `Flat illustration with strong colour about ${page.theme || "self-improvement"}: objects and scenes only. ` +
    `No real people, no faces, no photographs of people, no logos, no verification badges.`;
  const img = await geminiImage(userId, prompt);
  const stored = await storeImage(admin, userId, post.id, img.bytes, img.mime === "image/jpeg" ? "image/jpeg" : "image/png");
  await admin.from("fc_posts").update({ image_path: stored.path, image_url: stored.url }).eq("id", post.id);
  if (post.image_path) await admin.storage.from("fc_posts").remove([post.image_path]);
}

async function geminiDue(userId: string, page: Row, date: string): Promise<boolean> {
  if (!page.gemini_images || page.gemini_per_week <= 0) return false;
  const { data: s } = await admin.from("fc_settings").select("gemini_key_enc").eq("user_id", userId).maybeSingle();
  if (!s?.gemini_key_enc) return false;
  const { data } = await admin.from("fc_posts").select("for_date").eq("page_id", page.id).eq("kind", "gemini")
    .gte("for_date", addDays(date, -6)).order("for_date", { ascending: false });
  if ((data?.length || 0) >= page.gemini_per_week) return false;
  const gap = Math.floor(7 / page.gemini_per_week);
  return !data?.length || (Date.parse(date) - Date.parse(data[0].for_date)) / DAY >= gap;
}

// Makes a page's posts for one day: respects posts/day, the copied ratio and the quote bank.
export async function makeDay(userId: string, pageId: string, date: string, opts: { force?: boolean; count?: number } = {}) {
  const page = await getPage(userId, pageId);
  if (!opts.force && !opts.count) {
    const { data: run } = await admin.from("fc_runs").select("page_id").eq("page_id", pageId).eq("for_date", date).eq("kind", "make").maybeSingle();
    if (run) return { made: 0, skipped: true };
  }
  const { count: existing } = await admin.from("fc_posts").select("id", { count: "exact", head: true }).eq("page_id", pageId).eq("for_date", date);
  const ramp = await newPage(pageId);
  const strong = !ramp && await strongPage(pageId).catch(() => false);
  const target = ramp ? 1 : strong ? Math.max(2, page.posts_per_day) : page.posts_per_day;
  const n = opts.count ?? Math.max(0, target - (existing || 0));
  if (n === 0) {
    await admin.from("fc_runs").upsert({ user_id: userId, page_id: pageId, for_date: date, kind: "make", note: "already full" });
    return { made: 0 };
  }

  const ratio = Math.min(Number(page.copy_ratio), 0.5, ramp ? 0.3 : 0.5);
  let { total, copied } = await mix(pageId, date);
  const plan: ("copied" | "original" | "gemini")[] = [];
  if (await geminiDue(userId, page, date)) plan.push("gemini");
  const bank = await nextBankQuotes(pageId, n);
  let b = 0;
  while (plan.length < n) {
    const canCopy = b < bank.length && (copied + 1) / (total + 1) <= ratio + 1e-9 && copied + 1 <= Math.max(1, Math.floor((total + 1) / 2));
    if (canCopy) { plan.push("copied"); copied++; b++; }
    else plan.push("original");
    total++;
  }
  const originalsNeeded = plan.filter((p) => p !== "copied").length;
  // Trend alert: a topic rising across the references gets one priority original post.
  const trend = originalsNeeded ? await import("./fc_roadmap.ts").then((m) => m.takeTrend(pageId)).catch(() => null) : null;
  const lines = [
    ...(trend ? await writeOriginals(userId, page, 1, undefined, trend) : []),
    ...(originalsNeeded - (trend ? 1 : 0) > 0 ? await writeOriginals(userId, page, originalsNeeded - (trend ? 1 : 0)) : []),
  ];
  const slots: Slot[] = [];
  let bi = 0, li = 0;
  for (const p of plan) {
    if (p === "copied") { const q = bank[bi++]; slots.push({ kind: "card", quote: q.text, author: q.author, quote_id: q.id }); continue; }
    const line = lines[li++];
    if (!line) continue;
    slots.push({ kind: p === "gemini" ? "gemini" : "card", quote: line, author: null, quote_id: await saveOriginal(userId, pageId, line) });
  }
  const made = await insertPosts(userId, page, date, slots);
  await admin.from("fc_runs").upsert({ user_id: userId, page_id: pageId, for_date: date, kind: "make", note: strong ? "strong page: 2 posts" : ramp ? "new page: slow ramp" : null });
  return { made: made.length };
}

// "New one": swap a post for a fresh one of the same kind (copied → next bank quote, original → new line).
export async function newOne(userId: string, postId: string) {
  const { data: post } = await admin.from("fc_posts").select("*").eq("id", postId).eq("user_id", userId).maybeSingle();
  if (!post) throw new UserError("Post not found.");
  if (post.status === "posted" || post.status === "scheduled") throw new UserError("This post is already approved.");
  if (post.kind === "carousel") throw new UserError("Make a new carousel instead.");
  const page = await getPage(userId, post.page_id);
  let quote: string, author: string | null = null, quoteId: string | null = null;
  const next = post.author ? (await nextBankQuotes(page.id, 1, post.quote_id ? [post.quote_id] : []))[0] : null;
  if (next) { quote = next.text; author = next.author; quoteId = next.id; }
  else {
    const [line] = await writeOriginals(userId, page, 1);
    if (!line) throw new UserError("Couldn't write a new line. Try again.");
    quote = line; quoteId = await saveOriginal(userId, page.id, line);
  }
  if (post.quote_id) await admin.from("fc_quotes").update({ status: "skipped", used_post_id: null }).eq("id", post.quote_id).eq("origin", "copied");
  const [caption] = await writeCaptions(userId, page, [{ quote, author }]);
  const { data: updated, error } = await admin.from("fc_posts").update({ quote, author, quote_id: quoteId, caption }).eq("id", post.id).select().single();
  if (error) throw new UserError(error.message.includes("copied") ? "Too many copied posts on this page lately. Try an original." : "Couldn't save the new post.");
  if (quoteId) await admin.from("fc_quotes").update({ status: "used", used_post_id: post.id }).eq("id", quoteId);
  if (post.kind === "gemini") await drawGemini(userId, page, updated);
  else await renderPost(admin, updated, page);
  const { data: fresh } = await admin.from("fc_posts").select("*").eq("id", post.id).single();
  return fresh;
}

export async function today(userId: string) { return localParts(await userTz(userId)).date; }

// Research screen → "Use this quote".
export async function useQuote(userId: string, quoteId: string) {
  const { data: q } = await admin.from("fc_quotes").select("*").eq("id", quoteId).eq("user_id", userId).maybeSingle();
  if (!q || q.status !== "bank" || !q.page_id) throw new UserError("That quote is no longer in the bank.");
  const page = await getPage(userId, q.page_id);
  const date = await today(userId);
  const { total, copied } = await mix(page.id, date);
  if (copied + 1 > Math.max(1, Math.floor((total + 1) / 2))) throw new UserError("Copied posts would go above half on this page. Use “Write one like this” instead.");
  const [post] = await insertPosts(userId, page, date, [{ kind: "card", quote: q.text, author: q.author, quote_id: q.id }]);
  if (!post) throw new UserError("Couldn't make the post.");
  return post;
}

// Research screen → "Write one like this".
export async function writeLike(userId: string, pageId: string, text: string) {
  const page = await getPage(userId, pageId);
  const [line] = await writeOriginals(userId, page, 1, text.slice(0, 600));
  if (!line) throw new UserError("Couldn't write a line. Try again.");
  const quoteId = await saveOriginal(userId, pageId, line);
  const [post] = await insertPosts(userId, page, await today(userId), [{ kind: "card", quote: line, author: null, quote_id: quoteId }]);
  return post;
}

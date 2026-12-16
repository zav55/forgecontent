// Hourly: new comments on a page's posts → free Business Discovery check against the user's rules →
// passing creators go to the Queue with a ready DM. DMs are always sent by hand; nothing here sends a message.
import { admin } from "./fc_admin.ts";
import { aiJson, type Schema } from "./fc_llm.ts";
import { businessDiscovery, graph, GraphError, igAccountFor, markBroken } from "./fc_ig.ts";
import { localParts, userTz } from "./fc_agent_core.ts";

const CHECKS_PER_RUN = 40; // keeps each page well under Instagram's 200 calls/hour
export type Rules = { min_followers: number; max_followers: number; active_days: number; bio_include: string; bio_skip: string };

const words = (s: string) => s.toLowerCase().split(/[,\n]+/).map((w) => w.trim()).filter(Boolean);

export function passes(rules: Rules, c: { followers: number; bio: string; lastPostAt: string | null }) {
  if (c.followers < (rules.min_followers || 0)) return false;
  if (rules.max_followers && c.followers > rules.max_followers) return false;
  if (!c.lastPostAt || Date.now() - Date.parse(c.lastPostAt) > (rules.active_days || 14) * 86_400_000) return false;
  const bio = (c.bio || "").toLowerCase();
  const include = words(rules.bio_include || ""), skip = words(rules.bio_skip || "");
  if (include.length && !include.some((w) => bio.includes(w))) return false;
  if (skip.some((w) => bio.includes(w))) return false;
  return true;
}

const DM_SCHEMA: Schema = { type: "object", properties: { dm: { type: "string" } }, required: ["dm"], additionalProperties: false };

async function draftDm(userId: string, page: { name: string; theme: string }, dmNotes: string, c: { username: string; name: string; bio: string; comment: string }) {
  const out = await aiJson<{ dm: string }>(userId, "dm_draft", {
    system: "You write short, warm Instagram DMs a real person sends by hand. 2–4 sentences, no links, no hard sell, no emojis unless the style asks.",
    prompt: `I run the Instagram page "${page.name}" (${page.theme || "quotes"}). ${dmNotes ? `How I write DMs: ${dmNotes}` : ""}\n` +
      `@${c.username} (${c.name}) commented on my post: "${c.comment.slice(0, 300)}"\nTheir bio: ${c.bio.slice(0, 300)}\n` +
      `Write the first DM: thank them for the comment, mention something specific from their bio or comment, and open a conversation.`,
    schema: DM_SCHEMA,
  });
  return (out.dm || "").trim().slice(0, 1000);
}

// Queue learning: how much a creator looks like the ones you message (sent/saved) vs the ones you skip.
// Smoothed rates per follower size and per engagement band, averaged; 0.5 = no signal yet.
export type Outcome = { followers: number | null; engagement: number | null; status: string };
const fBucket = (f: number | null) => (f == null ? -1 : Math.min(7, Math.floor(Math.log10(Math.max(f, 1)))));
const eBucket = (e: number | null) => (e == null ? -1 : e < 0.01 ? 0 : e < 0.03 ? 1 : e < 0.06 ? 2 : 3);
export function learnedScore(history: Outcome[], c: { followers: number | null; engagement: number | null }): number {
  const rate = (pick: (o: Outcome) => boolean) => {
    const xs = history.filter(pick);
    const pos = xs.filter((o) => o.status === "sent" || o.status === "saved").length;
    const neg = xs.filter((o) => o.status === "skipped").length;
    return (pos + 1) / (pos + neg + 2);
  };
  const f = rate((o) => fBucket(o.followers) === fBucket(c.followers));
  const e = rate((o) => eBucket(o.engagement) === eBucket(c.engagement));
  return Number(((f + e) / 2).toFixed(3));
}

export async function checkComments(userId: string, pageId: string) {
  const acct = await igAccountFor(userId, pageId);
  if (!acct || acct.page_id !== pageId) return { skipped: "not_connected" };
  const { data: page } = await admin.from("fc_pages").select("id,name,theme,dm_cap").eq("id", pageId).single();
  if (!page) return { skipped: "no_page" };
  const { data: settings } = await admin.from("fc_settings").select("queue_rules,dm_notes,timezone").eq("user_id", userId).maybeSingle();
  const rules = (settings?.queue_rules || {}) as Rules;
  const tz = settings?.timezone || await userTz(userId);
  const dayStart = new Date(Date.now() - (localParts(tz).hour * 3600_000)).toISOString();
  const { count: foundToday } = await admin.from("fc_queue").select("id", { count: "exact", head: true }).eq("page_id", pageId).gte("created_at", dayStart);
  let room = Math.max(0, (page.dm_cap ?? 30) - (foundToday || 0));
  if (room === 0) return { capped: true };

  let media;
  try {
    media = await graph(`${acct.ig_user_id}/media`, acct.token, { fields: "id,permalink,timestamp,comments_count", limit: "10" });
  } catch (e) {
    if (e instanceof GraphError && e.code === 190) await markBroken(acct.id);
    throw e;
  }
  const recent = (media.data || []).filter((m: { timestamp: string; comments_count: number }) =>
    m.comments_count > 0 && Date.now() - Date.parse(m.timestamp) < 14 * 86_400_000);
  let checks = 0, added = 0;
  const { data: history } = await admin.from("fc_queue").select("followers,engagement,status").eq("user_id", userId)
    .in("status", ["sent", "saved", "skipped"]).gte("acted_at", new Date(Date.now() - 90 * 86_400_000).toISOString()).limit(1000);
  for (const m of recent) {
    const comments = await graph(`${m.id}/comments`, acct.token, { fields: "id,text,username,timestamp", limit: "50" }).catch(() => ({ data: [] }));
    for (const c of comments.data || []) {
      if (room === 0 || checks >= CHECKS_PER_RUN) break;
      if (!c.username || c.username === acct.username) continue;
      const { data: seen } = await admin.from("fc_seen_comments").insert({ comment_id: c.id, user_id: userId }).select("comment_id");
      if (!seen?.length) continue; // already handled
      const { data: known } = await admin.from("fc_queue").select("id").eq("user_id", userId).eq("username", c.username).maybeSingle();
      if (known) continue;
      checks++;
      const d = await businessDiscovery(acct, c.username, 6).catch(() => null);
      if (!d) continue; // personal accounts can't be checked: skipped
      const posts = d.media?.data || [];
      const followers = d.followers_count || 0;
      const lastPostAt = posts[0]?.timestamp || null;
      if (!passes(rules, { followers, bio: d.biography || "", lastPostAt })) continue;
      const engagement = posts.length && followers
        ? posts.reduce((s, p) => s + (p.like_count || 0) + (p.comments_count || 0), 0) / posts.length / followers : null;
      let dm = "";
      try { dm = await draftDm(userId, page, settings?.dm_notes || "", { username: c.username, name: d.name || c.username, bio: d.biography || "", comment: c.text || "" }); }
      catch (e) { console.warn("dm draft failed", (e as Error).message); }
      const { data: ours } = await admin.from("fc_posts").select("id").eq("ig_media_id", m.id).maybeSingle();
      const { error } = await admin.from("fc_queue").insert({
        user_id: userId, page_id: pageId, username: c.username, name: d.name || null, picture_url: d.profile_picture_url || null,
        followers, engagement: engagement == null ? null : Number(engagement.toFixed(4)), last_post_at: lastPostAt,
        bio: (d.biography || "").slice(0, 500), comment_text: (c.text || "").slice(0, 500), comment_id: c.id,
        post_id: ours?.id || null, post_permalink: m.permalink || null, dm_text: dm,
        score: (history?.length || 0) >= 10 ? learnedScore(history || [], { followers, engagement }) : null,
      });
      if (!error) { added++; room--; }
    }
  }
  return { added, checks };
}

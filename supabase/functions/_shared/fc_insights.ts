// Insights: per-post results and daily reach from Instagram, the Sunday report, the morning notification.
// Secrets for push: FC_VAPID_PUBLIC_KEY, FC_VAPID_PRIVATE_KEY, FC_VAPID_SUBJECT (mailto: or https: address).
import webpush from "npm:web-push@3.6.7";
import { admin } from "./fc_admin.ts";
import { aiJson, type Schema } from "./fc_llm.ts";
import { graph, GraphError, igAccountFor, markBroken } from "./fc_ig.ts";
import { localParts, userTz } from "./fc_agent_core.ts";

const DAY = 86_400_000;
const isoDay = (t: number) => new Date(t).toISOString().slice(0, 10);

async function mediaInsights(mediaId: string, token: string): Promise<Record<string, number>> {
  // "views" is not available on every media type: retry without it.
  for (const metric of ["reach,likes,comments,saved,shares,views", "reach,likes,comments,saved,shares"]) {
    try {
      const r = await graph(`${mediaId}/insights`, token, { metric });
      return Object.fromEntries((r.data || []).map((m: { name: string; values?: { value: number }[]; total_value?: { value: number } }) =>
        [m.name, m.total_value?.value ?? m.values?.[0]?.value ?? 0]));
    } catch (e) {
      if (e instanceof GraphError && e.code === 190) throw e;
    }
  }
  return {};
}

// Daily (3 AM local): results for the page's posts from the last 14 days + account reach for the last 7 days.
export async function pullStats(userId: string, pageId: string) {
  const acct = await igAccountFor(userId, pageId);
  if (!acct || acct.page_id !== pageId) return { skipped: "not_connected" };
  try {
    const { data: posts } = await admin.from("fc_posts").select("id,ig_media_id").eq("page_id", pageId).eq("status", "posted")
      .not("ig_media_id", "is", null).gte("posted_at", new Date(Date.now() - 14 * DAY).toISOString());
    for (const p of posts || []) {
      const m = await mediaInsights(p.ig_media_id, acct.token);
      await admin.from("fc_post_stats").upsert({
        post_id: p.id, user_id: userId, page_id: pageId, reach: m.reach || 0, likes: m.likes || 0, comments: m.comments || 0,
        saves: m.saved || 0, shares: m.shares || 0, views: m.views ?? null, fetched_at: new Date().toISOString(),
      });
    }
    const since = Math.floor((Date.now() - 8 * DAY) / 1000), until = Math.floor(Date.now() / 1000);
    const r = await graph(`${acct.ig_user_id}/insights`, acct.token, { metric: "reach", period: "day", since: String(since), until: String(until) }).catch(() => null);
    const values: { value: number; end_time: string }[] = r?.data?.[0]?.values || [];
    const rows = values.map((v) => ({ page_id: pageId, user_id: userId, day: isoDay(Date.parse(v.end_time) - DAY), reach: v.value }));
    const info = await graph(acct.ig_user_id, acct.token, { fields: "followers_count" }).catch(() => null);
    if (rows.length) await admin.from("fc_page_days").upsert(rows, { onConflict: "page_id,day", ignoreDuplicates: false });
    if (info?.followers_count != null) {
      await admin.from("fc_page_days").upsert({ page_id: pageId, user_id: userId, day: isoDay(Date.now()), followers: info.followers_count }, { onConflict: "page_id,day" });
    }
    await import("./fc_roadmap.ts").then((m) => m.updateBestTime(userId, pageId)).catch(() => null);
    return { posts: posts?.length || 0, days: rows.length };
  } catch (e) {
    if (e instanceof GraphError && e.code === 190) await markBroken(acct.id);
    throw e;
  }
}

const REPORT_SCHEMA: Schema = {
  type: "object",
  properties: { best: { type: "string" }, worst: { type: "string" }, changing: { type: "string" } },
  required: ["best", "worst", "changing"], additionalProperties: false,
};

// Sunday: one short report across the user's pages.
export async function weeklyReport(userId: string) {
  const tz = await userTz(userId);
  const today = localParts(tz).date;
  const weekStart = isoDay(Date.parse(today) - 6 * DAY), prevStart = isoDay(Date.parse(today) - 13 * DAY);
  const { data: pages } = await admin.from("fc_pages").select("id,name").eq("user_id", userId);
  const lines: string[] = [];
  const pagesOut = [];
  for (const p of pages || []) {
    const { data: days } = await admin.from("fc_page_days").select("day,reach").eq("page_id", p.id).gte("day", prevStart);
    const sum = (from: string, to?: string) => (days || []).filter((d) => d.day >= from && (!to || d.day < to)).reduce((s, d) => s + (d.reach || 0), 0);
    const reach = sum(weekStart), prev = sum(prevStart, weekStart);
    const { data: stats } = await admin.from("fc_post_stats").select("reach,saves,shares,fc_posts!inner(quote,author,posted_at)")
      .eq("page_id", p.id).gte("fc_posts.posted_at", new Date(Date.parse(weekStart)).toISOString()).order("reach", { ascending: false });
    // deno-lint-ignore no-explicit-any
    const s = (stats || []) as any[];
    const best = s[0], worst = s.length > 1 ? s[s.length - 1] : null;
    pagesOut.push({ page_id: p.id, name: p.name, reach, prev, posts: s.length, best: best?.fc_posts?.quote || null, best_reach: best?.reach ?? null, worst: worst?.fc_posts?.quote || null, worst_reach: worst?.reach ?? null });
    lines.push(`${p.name}: reach ${reach} (last week ${prev}), ${s.length} posts. Best: "${(best?.fc_posts?.quote || "-").slice(0, 120)}" (${best?.reach ?? "-"}). Worst: "${(worst?.fc_posts?.quote || "-").slice(0, 120)}" (${worst?.reach ?? "-"}).`);
  }
  let summary = { best: "", worst: "", changing: "" };
  if (pagesOut.some((p) => p.posts > 0)) {
    summary = await aiJson<typeof summary>(userId, "weekly_report", {
      system: "You write a calm weekly report for someone running Instagram quote pages. Plain words, one sentence each, no hype.",
      prompt: `This week across my pages:\n${lines.join("\n")}\n\nGive: what worked best, what worked worst, and what is changing (one practical next step).`,
      schema: REPORT_SCHEMA,
    }).catch(() => summary);
  }
  await admin.from("fc_reports").upsert({ user_id: userId, week_start: weekStart, body: { pages: pagesOut, ...summary } }, { onConflict: "user_id,week_start" });
  return { pages: pagesOut.length };
}

// Web Push keys: FC_VAPID_* secrets if set, else a pair generated once and kept in fc_app_keys (service role only).
export async function vapidKeys(): Promise<{ publicKey: string; privateKey: string }> {
  const pub = Deno.env.get("FC_VAPID_PUBLIC_KEY"), priv = Deno.env.get("FC_VAPID_PRIVATE_KEY");
  if (pub && priv) return { publicKey: pub, privateKey: priv };
  const { data } = await admin.from("fc_app_keys").select("value").eq("key", "vapid").maybeSingle();
  if (data?.value) return JSON.parse(data.value);
  const fresh = webpush.generateVAPIDKeys();
  await admin.from("fc_app_keys").upsert({ key: "vapid", value: JSON.stringify(fresh) }, { onConflict: "key", ignoreDuplicates: true });
  const { data: kept } = await admin.from("fc_app_keys").select("value").eq("key", "vapid").single();
  return JSON.parse(kept!.value);
}

let vapidSet = false;
// Morning: one notification, "N posts ready — approve?". Dead subscriptions are removed.
export async function notifyMorning(userId: string) {
  const { publicKey, privateKey } = await vapidKeys();
  if (!vapidSet) { webpush.setVapidDetails(Deno.env.get("FC_VAPID_SUBJECT") || "mailto:support@forgecontent.app", publicKey, privateKey); vapidSet = true; }
  const date = localParts(await userTz(userId)).date;
  const { count } = await admin.from("fc_posts").select("id", { count: "exact", head: true }).eq("user_id", userId).eq("for_date", date).eq("status", "ready").not("image_url", "is", null);
  if (!count) return { skipped: "nothing_ready" };
  const { data: subs } = await admin.from("fc_push_subs").select("*").eq("user_id", userId);
  const payload = JSON.stringify({ title: "Forge Content", body: `${count} ${count === 1 ? "post" : "posts"} ready — approve?`, url: "/" });
  let sent = 0;
  for (const s of subs || []) {
    try { await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 6 * 3600 }); sent++; }
    catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) await admin.from("fc_push_subs").delete().eq("id", s.id);
    }
  }
  return { sent };
}

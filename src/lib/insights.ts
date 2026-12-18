import { sb } from "./supabase";
import { agent, listIgAccounts, listReferences, type IgAccount, type Page, type Reference } from "./data";

export type Health = "good" | "watch" | "bad";
export type PostStat = { post_id: string; page_id: string; reach: number; likes: number; comments: number; saves: number; shares: number; quote: string; image_url: string | null; posted_at: string | null };
export type Report = { week_start: string; body: { best: string; worst: string; changing: string; pages: { page_id: string; name: string; reach: number; prev: number; posts: number }[] } };
export type Usage = { gemini_calls: number; claude_usd: number; images: number; images_usd: number; ig_calls: number };
export type PageInsight = {
  page: Page; health: Health; reasons: string[]; reach: number; prevReach: number; copiedShare: number; posts30: number;
  best: PostStat | null; worst: PostStat | null; account: IgAccount | null;
};

const DAY = 86_400_000;
const isoDay = (t: number) => new Date(t).toISOString().slice(0, 10);

// One health mark per page: filled = good, half = watch, ring = needs you. Reasons are shown in plain words.
export function healthOf(p: { account: IgAccount | null; copiedShare: number; posts30: number; reach: number; prevReach: number; flagged: number }): { health: Health; reasons: string[] } {
  const bad: string[] = [], watch: string[] = [];
  if (p.account?.status === "broken") bad.push("Instagram signed this page out");
  if (p.posts30 >= 4 && p.copiedShare > 0.5) bad.push("More than half the posts are copied");
  else if (p.posts30 >= 4 && p.copiedShare > 0.4) watch.push("Copied posts are close to half");
  if (p.prevReach > 100 && p.reach < 0.4 * p.prevReach) bad.push("Reach dropped hard this week");
  else if (p.prevReach > 100 && p.reach < 0.8 * p.prevReach) watch.push("Reach is down this week");
  if (!p.account) watch.push("Not connected to Instagram");
  if (p.flagged) watch.push(`${p.flagged} reference${p.flagged > 1 ? "s" : ""} to swap`);
  return bad.length ? { health: "bad", reasons: [...bad, ...watch] } : watch.length ? { health: "watch", reasons: watch } : { health: "good", reasons: ["All good"] };
}

export async function pageHealth(pages: Page[]): Promise<Record<string, { health: Health; reasons: string[] }>> {
  const all = await loadInsights(pages);
  return Object.fromEntries(all.map((i) => [i.page.id, { health: i.health, reasons: i.reasons }]));
}

export async function loadInsights(pages: Page[]): Promise<PageInsight[]> {
  if (!pages.length) return [];
  const since30 = isoDay(Date.now() - 29 * DAY), since14 = isoDay(Date.now() - 14 * DAY), weekStart = isoDay(Date.now() - 7 * DAY);
  const [accounts, refs, days, posts, stats] = await Promise.all([
    listIgAccounts().catch(() => [] as IgAccount[]),
    listReferences().catch(() => [] as Reference[]),
    sb.from("fc_page_days").select("page_id,day,reach").gte("day", since14).then((r) => r.data || []),
    sb.from("fc_posts").select("id,page_id,author,for_date").gte("for_date", since30).then((r) => r.data || []),
    sb.from("fc_post_stats").select("post_id,page_id,reach,likes,comments,saves,shares,fc_posts(quote,image_url,posted_at)")
      .gte("fetched_at", new Date(Date.now() - 9 * DAY).toISOString()).then((r) => r.data || []),
  ]);
  return pages.map((page) => {
    const d = days.filter((x) => x.page_id === page.id);
    const reach = d.filter((x) => x.day >= weekStart).reduce((s, x) => s + (x.reach || 0), 0);
    const prevReach = d.filter((x) => x.day < weekStart).reduce((s, x) => s + (x.reach || 0), 0);
    const mine = posts.filter((x) => x.page_id === page.id);
    const copiedShare = mine.length ? mine.filter((x) => x.author).length / mine.length : 0;
    const st: PostStat[] = stats.filter((s) => s.page_id === page.id).map((s: any) => ({ ...s, quote: s.fc_posts?.quote || "", image_url: s.fc_posts?.image_url || null, posted_at: s.fc_posts?.posted_at || null }))
      .filter((s) => s.posted_at && s.posted_at >= new Date(Date.now() - 7 * DAY).toISOString()).sort((a, b) => b.reach - a.reach);
    const account = accounts.find((a) => a.page_id === page.id) || null;
    const flagged = refs.filter((r) => r.page_id === page.id && r.flag).length;
    const h = healthOf({ account, copiedShare, posts30: mine.length, reach, prevReach, flagged });
    return { page, ...h, reach, prevReach, copiedShare, posts30: mine.length, best: st[0] || null, worst: st.length > 1 ? st[st.length - 1] : null, account };
  });
}

export async function latestReport(): Promise<Report | null> {
  const { data } = await sb.from("fc_reports").select("week_start,body").order("week_start", { ascending: false }).limit(1).maybeSingle();
  return data as Report | null;
}

export async function monthUsage(): Promise<Usage> {
  const start = new Date(); start.setDate(1);
  const { data } = await sb.from("fc_usage").select("provider,calls,cost_usd").gte("day", isoDay(start.getTime()));
  const u: Usage = { gemini_calls: 0, claude_usd: 0, images: 0, images_usd: 0, ig_calls: 0 };
  for (const r of data || []) {
    if (r.provider === "gemini") u.gemini_calls += r.calls;
    if (r.provider === "claude") u.claude_usd += Number(r.cost_usd);
    if (r.provider === "gemini_image") { u.images += r.calls; u.images_usd += Number(r.cost_usd); }
    if (r.provider === "instagram") u.ig_calls += r.calls;
  }
  return u;
}

// Morning notification: registers the service worker and saves this device's push subscription.
export async function enablePush(): Promise<boolean> {
  if (!("serviceWorker" in navigator) || !("PushManager" in window)) return false;
  const key = (import.meta.env.VITE_VAPID_PUBLIC_KEY as string | undefined) || (await agent<{ key: string }>("push_key")).key;
  if (!key) return false;
  if ((await Notification.requestPermission()) !== "granted") return false;
  const reg = await navigator.serviceWorker.register("/sw.js");
  await navigator.serviceWorker.ready;
  const raw = Uint8Array.from(atob(key.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (key.length % 4)) % 4)), (c) => c.charCodeAt(0));
  const sub = (await reg.pushManager.getSubscription()) || (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: raw }));
  const j = sub.toJSON();
  const { error } = await sb.from("fc_push_subs").insert({ endpoint: sub.endpoint, p256dh: j.keys?.p256dh, auth: j.keys?.auth });
  return !error || error.code === "23505";
}

export async function setNotify(userId: string, on: boolean, hour: number) {
  await sb.from("fc_settings").update({ notify_on: on, notify_hour: hour }).eq("user_id", userId);
}

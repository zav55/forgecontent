// Scheduled jobs and actions added by later phases (Instagram, Queue, Insights...).
import { approve, approveAll, publishDue, reelUploaded } from "../_shared/fc_publish.ts";
import { checkComments } from "../_shared/fc_queue.ts";
import { connectUrl, linkAccount, unlinkAccount } from "../_shared/fc_connect.ts";
import { UserError } from "../_shared/fc_agent_core.ts";
import { notifyMorning, pullStats, vapidKeys, weeklyReport } from "../_shared/fc_insights.ts";
import { makeCarousel, nextWeekDates, refreshTemplates, starterKit, weekPosts } from "../_shared/fc_roadmap.ts";
import { admin } from "../_shared/fc_admin.ts";
import { cronSecret } from "../_shared/fc_secrets.ts";

const SELF = `${Deno.env.get("SUPABASE_URL")}/functions/v1/fc_agent`;
declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void };
const fireSelf = async (body: Record<string, unknown>) =>
  fetch(SELF, { method: "POST", headers: { "content-type": "application/json", "x-fc-cron": await cronSecret() }, body: JSON.stringify(body) })
    .then((r) => r.body?.cancel()).catch((e) => console.warn("fan-out failed", e.message));
const addDays = (date: string, n: number) => new Date(Date.parse(date + "T00:00:00Z") + n * 86_400_000).toISOString().slice(0, 10);

type Fire = (body: Record<string, unknown>) => Promise<unknown>;
type Local = { date: string; hour: number; weekday: string };
const uuid = (v: unknown) => (typeof v === "string" && /^[0-9a-f-]{36}$/i.test(v) ? v : null);
const need = (v: string | null, what: string) => { if (!v) throw new UserError(`${what} not found.`); return v; };

export function cronHooks(fire: Fire, userId: string, pageIds: string[], local: Local, prefs: { notify_on: boolean; notify_hour: number }): Promise<unknown>[] {
  // Hourly: new comments → Queue (pages that aren't connected return straight away).
  const jobs = pageIds.map((pageId) => fire({ action: "cron_comments", user_id: userId, page_id: pageId }));
  if (local.hour === 3) jobs.push(...pageIds.map((pageId) => fire({ action: "cron_stats", user_id: userId, page_id: pageId })));
  if (prefs.notify_on && local.hour === prefs.notify_hour) jobs.push(fire({ action: "cron_notify", user_id: userId }));
  if (local.weekday === "Sun" && local.hour === 6) jobs.push(fire({ action: "cron_weekly", user_id: userId }));
  // Week planner: Sunday 4 AM makes next week's posts too, ready to approve in one sitting.
  if (local.weekday === "Sun" && local.hour === 4) {
    for (let i = 1; i <= 7; i++) jobs.push(...pageIds.map((pageId) => fire({ action: "cron_make", user_id: userId, page_id: pageId, date: addDays(local.date, i) })));
  }
  return jobs;
}

export const userActions: {
  cron: Record<string, (body: Record<string, unknown>) => Promise<unknown>>;
  app: Record<string, (userId: string, body: Record<string, unknown>) => Promise<unknown>>;
} = {
  cron: {
    publish: () => publishDue(),
    cron_comments: (b) => checkComments(need(uuid(b.user_id), "User"), need(uuid(b.page_id), "Page")),
    cron_stats: (b) => pullStats(need(uuid(b.user_id), "User"), need(uuid(b.page_id), "Page")),
    cron_notify: (b) => notifyMorning(need(uuid(b.user_id), "User")),
    cron_weekly: (b) => weeklyReport(need(uuid(b.user_id), "User")),
    templates: () => refreshTemplates(),
    // Self-tests for setup checks (scheduler secret only): draw a sample card, ask the backup AI one question.
    selftest_render: async () => {
      const { cardPainter, storeImage } = await import("../_shared/fc_card.ts");
      const paint = await cardPainter(admin, { name: "Forge Content", handle: "@forgecontent", avatar_path: null, card_bg: "#000000", card_text: "#ffffff", quote_size: 52, name_font: null, quote_font: null });
      const img = await storeImage(admin, "selftest", "card", await paint("Starting from zero isn't a disadvantage. It means everything you build from here is proof.", "Self test"));
      return { image_url: img.url };
    },
    selftest_ai: async () => {
      const { aiJson } = await import("../_shared/fc_llm.ts");
      const out = await aiJson<{ line: string }>("00000000-0000-0000-0000-000000000000", "selftest", {
        system: "You write one short original line for an Instagram quote page.",
        prompt: "Write one line about discipline, under 15 words.",
        schema: { type: "object", properties: { line: { type: "string" } }, required: ["line"], additionalProperties: false },
      });
      return { line: out.line };
    },
  },
  app: {
    connect_start: async (userId, b) => ({ url: await connectUrl(userId, uuid(b.page_id)) }),
    link_account: (userId, b) => linkAccount(userId, need(uuid(b.account_id), "Account"), need(uuid(b.page_id), "Page")),
    unlink_account: (userId, b) => unlinkAccount(userId, need(uuid(b.page_id), "Page")),
    approve: (userId, b) => approve(userId, (Array.isArray(b.post_ids) ? b.post_ids : []).map(uuid).filter((x): x is string => !!x)),
    approve_all: (userId) => approveAll(userId),
    reel_uploaded: (userId, b) => reelUploaded(userId, need(uuid(b.post_id), "Post"), String(b.path || "")),
    check_comments: (userId, b) => checkComments(userId, need(uuid(b.page_id), "Page")),
    refresh_insights: async (userId) => {
      const { data } = await (await import("../_shared/fc_admin.ts")).admin.from("fc_pages").select("id").eq("user_id", userId);
      for (const p of data || []) await pullStats(userId, p.id).catch((e) => console.warn("stats failed", e.message));
      return weeklyReport(userId);
    },
    test_notification: (userId) => notifyMorning(userId),
    push_key: async () => ({ key: (await vapidKeys()).publicKey }),
    plan_week: async (userId) => {
      const [{ data: pages }, dates] = await Promise.all([admin.from("fc_pages").select("id").eq("user_id", userId), nextWeekDates(userId)]);
      const jobs = (pages || []).flatMap((p) => dates.map((date) => fireSelf({ action: "cron_make", user_id: userId, page_id: p.id, date })));
      EdgeRuntime.waitUntil(Promise.all(jobs));
      return { started: jobs.length };
    },
    approve_week: async (userId) => approve(userId, await weekPosts(userId)),
    make_carousel: async (userId, b) => {
      const topic = String(b.topic || "").trim();
      if (!topic) throw new UserError("Give the carousel a topic.");
      return { post: await makeCarousel(userId, need(uuid(b.page_id), "Page"), topic) };
    },
    starter_kit: (userId, b) => starterKit(userId, need(uuid(b.page_id), "Page")),
  },
};

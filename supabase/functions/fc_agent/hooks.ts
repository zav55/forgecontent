// Scheduled jobs and actions added by later phases (Instagram, Queue, Insights...).
import { approve, approveAll, publishDue, reelUploaded } from "../_shared/fc_publish.ts";
import { checkComments } from "../_shared/fc_queue.ts";
import { connectUrl, linkAccount, unlinkAccount } from "../_shared/fc_connect.ts";
import { UserError } from "../_shared/fc_agent_core.ts";
import { notifyMorning, pullStats, weeklyReport } from "../_shared/fc_insights.ts";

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
  },
};

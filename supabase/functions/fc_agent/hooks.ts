// Extra scheduled jobs and actions added by later phases (Instagram, Queue, Insights...).
type Fire = (body: Record<string, unknown>) => Promise<unknown>;
type Local = { date: string; hour: number; weekday: string };

export function cronHooks(_fire: Fire, _userId: string, _pageIds: string[], _local: Local): Promise<unknown>[] {
  return [];
}

export const userActions: {
  cron: Record<string, (body: Record<string, unknown>) => Promise<unknown>>;
  app: Record<string, (userId: string, body: Record<string, unknown>) => Promise<unknown>>;
} = { cron: {}, app: {} };

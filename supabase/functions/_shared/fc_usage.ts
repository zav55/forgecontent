import { admin } from "./fc_admin.ts";

// AI and API usage for the cost meter.
export async function logUsage(userId: string, provider: string, task: string, inTok = 0, outTok = 0, cost = 0) {
  await admin.from("fc_usage").insert({ user_id: userId, provider, task, in_tokens: inTok, out_tokens: outTok, cost_usd: cost });
}

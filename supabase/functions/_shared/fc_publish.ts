// Approval + auto-posting through Instagram's official Content Publishing API. Nothing posts without approval.
import { decode as decodePng } from "npm:fast-png@7.0.1";
import jpeg from "npm:jpeg-js@0.4.4";
import { admin } from "./fc_admin.ts";
import { storeImage } from "./fc_card.ts";
import { graph, GraphError, igAccountFor, markBroken } from "./fc_ig.ts";
import { localParts, userTz, UserError } from "./fc_agent_core.ts";
import { logUsage } from "./fc_llm.ts";

// UTC instant for a wall-clock time in a time zone (handles DST by correcting twice).
export function zonedToUtc(date: string, time: string, tz: string): Date {
  const [y, m, d] = date.split("-").map(Number);
  const [hh, mm] = time.split(":").map(Number);
  let t = Date.UTC(y, m - 1, d, hh, mm);
  for (let i = 0; i < 2; i++) {
    const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
      timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
    }).formatToParts(new Date(t)).map((x) => [x.type, x.value]));
    const shown = Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour), Number(p.minute));
    t += Date.UTC(y, m - 1, d, hh, mm) - shown;
  }
  return new Date(t);
}

// Approve: posts go to the page's next free posting time (or by hand when the page isn't connected / auto-post is off).
export async function approve(userId: string, postIds: string[]) {
  const tz = await userTz(userId);
  const { data: posts } = await admin.from("fc_posts").select("*").eq("user_id", userId).in("id", postIds).eq("status", "ready");
  const out: { id: string; status: string; scheduled_at: string | null }[] = [];
  for (const post of posts || []) {
    if (!post.image_url) continue;
    const { data: page } = await admin.from("fc_pages").select("*").eq("id", post.page_id).single();
    const acct = await igAccountFor(userId, page.id);
    const linked = !!acct && acct.page_id === page.id;
    if (!linked || !page.auto_post) {
      await admin.from("fc_posts").update({ status: "by_hand", approved_at: new Date().toISOString() }).eq("id", post.id);
      out.push({ id: post.id, status: "by_hand", scheduled_at: null });
      continue;
    }
    const { data: taken } = await admin.from("fc_posts").select("scheduled_at").eq("page_id", page.id).eq("for_date", post.for_date)
      .in("status", ["scheduled", "publishing", "posted"]);
    const used = new Set((taken || []).map((t) => t.scheduled_at && new Date(t.scheduled_at).toISOString()));
    // Best time (learned from the page's own results) replaces the first posting time when switched on.
    const times = page.use_best_time && page.best_time
      ? [page.best_time, ...page.post_times.filter((t: string) => t !== page.best_time).slice(1)].sort()
      : [...page.post_times].sort();
    let when: Date | null = null;
    for (const t of times) {
      const at = zonedToUtc(post.for_date, t, tz);
      if (!used.has(at.toISOString())) { when = at; break; }
    }
    when ??= new Date(zonedToUtc(post.for_date, times[times.length - 1], tz).getTime() + 3 * 3600_000 * (used.size - times.length + 1));
    if (when.getTime() < Date.now() + 60_000) when = new Date(Date.now() + 2 * 60_000);
    const reel = page.reels_mode === "auto" ? {} : { reel_status: "by_hand" };
    await admin.from("fc_posts").update({ status: "scheduled", scheduled_at: when.toISOString(), approved_at: new Date().toISOString(), post_error: null, ...reel }).eq("id", post.id);
    out.push({ id: post.id, status: "scheduled", scheduled_at: when.toISOString() });
  }
  return out;
}

export async function approveAll(userId: string) {
  const date = localParts(await userTz(userId)).date;
  const { data } = await admin.from("fc_posts").select("id").eq("user_id", userId).eq("for_date", date).eq("status", "ready").not("image_url", "is", null);
  return approve(userId, (data || []).map((p) => p.id));
}

// The browser uploaded an mp4 reel for an auto-reels page: post it 30 minutes after the image.
export async function reelUploaded(userId: string, postId: string, path: string) {
  if (!path.startsWith(`${userId}/`) || !path.endsWith(".mp4")) throw new UserError("Bad reel file.");
  const { data: post } = await admin.from("fc_posts").select("id,status,page_id").eq("id", postId).eq("user_id", userId).maybeSingle();
  if (!post) throw new UserError("Post not found.");
  const url = admin.storage.from("fc_reels").getPublicUrl(path).data.publicUrl;
  await admin.from("fc_posts").update({ reel_path: path, reel_url: url, reel_status: post.status === "scheduled" ? "scheduled" : "by_hand" }).eq("id", postId);
  return { ok: true };
}

// Instagram's API takes JPEG only: convert PNG cards once at publish time.
async function jpegUrl(userId: string, post: { id: string; image_url: string }): Promise<string> {
  const r = await fetch(post.image_url);
  if (!r.ok) throw new Error("image_missing");
  const bytes = new Uint8Array(await r.arrayBuffer());
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return post.image_url;
  const png = decodePng(bytes);
  const ch = png.channels;
  const rgba = new Uint8Array(png.width * png.height * 4);
  for (let i = 0, j = 0; i < png.width * png.height; i++, j += ch) {
    rgba[i * 4] = png.data[j]; rgba[i * 4 + 1] = png.data[j + (ch >= 3 ? 1 : 0)]; rgba[i * 4 + 2] = png.data[j + (ch >= 3 ? 2 : 0)]; rgba[i * 4 + 3] = 255;
  }
  const out = jpeg.encode({ data: rgba, width: png.width, height: png.height }, 92);
  return (await storeImage(admin, userId, `${post.id}-ig`, new Uint8Array(out.data), "image/jpeg")).url;
}

async function waitFinished(container: string, token: string, tries: number) {
  for (let i = 0; i < tries; i++) {
    const s = await graph(container, token, { fields: "status_code" });
    if (s.status_code === "FINISHED") return true;
    if (s.status_code === "ERROR" || s.status_code === "EXPIRED") throw new Error(`container_${s.status_code}`);
    await new Promise((r) => setTimeout(r, 2000));
  }
  return false;
}

async function publishImage(post: Record<string, string>) {
  const acct = await igAccountFor(post.user_id, post.page_id);
  if (!acct || acct.page_id !== post.page_id) throw new Error("not_connected");
  try {
    let c: { id: string };
    if (post.kind === "carousel") {
      // Carousel: one container per slide, then the carousel container.
      const urls = (post.slide_urls as unknown as string[]) || [];
      const children: string[] = [];
      for (let i = 0; i < urls.length; i++) {
        const image_url = await jpegUrl(post.user_id, { id: `${post.id}-s${i + 1}`, image_url: urls[i] });
        const child = await graph(`${acct.ig_user_id}/media`, acct.token, { image_url, is_carousel_item: "true" }, "POST");
        await waitFinished(child.id, acct.token, 8);
        children.push(child.id);
      }
      c = await graph(`${acct.ig_user_id}/media`, acct.token, { media_type: "CAROUSEL", children: children.join(","), caption: post.caption }, "POST");
    } else {
      const image_url = await jpegUrl(post.user_id, post as { id: string; image_url: string });
      c = await graph(`${acct.ig_user_id}/media`, acct.token, { image_url, caption: post.caption }, "POST");
    }
    await waitFinished(c.id, acct.token, 8);
    const pub = await graph(`${acct.ig_user_id}/media_publish`, acct.token, { creation_id: c.id }, "POST");
    const info = await graph(pub.id, acct.token, { fields: "permalink" }).catch(() => ({}));
    await admin.from("fc_posts").update({ status: "posted", posted_at: new Date().toISOString(), ig_media_id: pub.id, permalink: info.permalink || null, post_error: null }).eq("id", post.id);
    await logUsage(post.user_id, "instagram", "publish");
  } catch (e) {
    if (e instanceof GraphError && e.code === 190) await markBroken(acct.id);
    throw e;
  }
}

async function publishReel(post: Record<string, string>) {
  const acct = await igAccountFor(post.user_id, post.page_id);
  if (!acct || acct.page_id !== post.page_id) throw new Error("not_connected");
  let container = post.reel_container;
  if (!container) {
    const c = await graph(`${acct.ig_user_id}/media`, acct.token, { media_type: "REELS", video_url: post.reel_url, caption: post.caption, share_to_feed: "true" }, "POST");
    container = c.id;
    await admin.from("fc_posts").update({ reel_status: "processing", reel_container: container }).eq("id", post.id);
  }
  if (!(await waitFinished(container, acct.token, 4))) return; // still processing: the next run finishes it
  const pub = await graph(`${acct.ig_user_id}/media_publish`, acct.token, { creation_id: container }, "POST");
  await admin.from("fc_posts").update({ reel_status: "posted", reel_media_id: pub.id }).eq("id", post.id);
  await logUsage(post.user_id, "instagram", "publish_reel");
}

const plain = (e: unknown) => {
  const m = (e as Error).message || "";
  if (m === "not_connected") return "This page isn't connected to Instagram any more. Post it by hand or reconnect.";
  if (e instanceof GraphError && e.code === 190) return "Instagram signed this page out. Reconnect it in Pages → Connect.";
  if (e instanceof GraphError && e.code === 9) return "Instagram's daily posting limit was reached. Try again tomorrow.";
  return "Instagram didn't take this post. Post it by hand, or approve it again later.";
};

// Every 5 minutes: publish what is due. Claims each post first so two runs never post it twice.
export async function publishDue() {
  const now = new Date().toISOString();
  const { data: due } = await admin.from("fc_posts").select("*").eq("status", "scheduled").lte("scheduled_at", now).limit(25);
  let posted = 0;
  for (const p of due || []) {
    const { data: claimed } = await admin.from("fc_posts").update({ status: "publishing" }).eq("id", p.id).eq("status", "scheduled").select("id");
    if (!claimed?.length) continue;
    try { await publishImage(p); posted++; }
    catch (e) {
      console.warn("publish failed", p.id, (e as Error).message);
      await admin.from("fc_posts").update({ status: "failed", post_error: plain(e) }).eq("id", p.id);
    }
  }
  const reelTime = new Date(Date.now() - 30 * 60_000).toISOString();
  const { data: reels } = await admin.from("fc_posts").select("*").in("reel_status", ["scheduled", "processing"]).eq("status", "posted")
    .lte("scheduled_at", reelTime).limit(10);
  for (const p of reels || []) {
    try { await publishReel(p); }
    catch (e) {
      console.warn("reel failed", p.id, (e as Error).message);
      await admin.from("fc_posts").update({ reel_status: "failed", post_error: plain(e) }).eq("id", p.id);
    }
  }
  return { posted };
}

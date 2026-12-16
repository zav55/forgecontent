// Pure-logic tests. Run: deno test --allow-env --allow-read --allow-net supabase/functions/_shared/fc_test.ts
// (SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY can be dummies: nothing here touches the database.)
import { assert, assertEquals } from "jsr:@std/assert@1";
Deno.env.set("SUPABASE_URL", Deno.env.get("SUPABASE_URL") || "http://localhost:54321");
Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "dummy");
const { zonedToUtc } = await import("./fc_publish.ts");
const { passes } = await import("./fc_queue.ts");
const { localParts, norm } = await import("./fc_agent_core.ts");

Deno.test("posting time in the user's zone becomes the right UTC instant", () => {
  assertEquals(zonedToUtc("2026-12-29", "09:00", "Asia/Karachi").toISOString(), "2026-12-29T04:00:00.000Z");
  assertEquals(zonedToUtc("2026-07-01", "09:00", "America/New_York").toISOString(), "2026-07-01T13:00:00.000Z"); // summer time
  assertEquals(zonedToUtc("2026-12-01", "09:00", "America/New_York").toISOString(), "2026-12-01T14:00:00.000Z");
});

Deno.test("local hour and date follow the time zone", () => {
  const at = new Date("2026-12-28T23:30:00Z");
  assertEquals(localParts("Asia/Karachi", at), { date: "2026-12-29", hour: 4, weekday: "Tue" });
  assertEquals(localParts("Not/AZone", at).date, "2026-12-28");
});

Deno.test("quote bank key ignores case and punctuation", () => {
  assertEquals(norm("You become what you repeat."), norm("you become — what you REPEAT"));
});

Deno.test("commenter rules", () => {
  const rules = { min_followers: 1000, max_followers: 500000, active_days: 14, bio_include: "coach, creator", bio_skip: "giveaway" };
  const recent = new Date(Date.now() - 2 * 86400000).toISOString();
  assert(passes(rules, { followers: 5000, bio: "Fitness coach", lastPostAt: recent }));
  assert(!passes(rules, { followers: 500, bio: "Fitness coach", lastPostAt: recent }));
  assert(!passes(rules, { followers: 5000, bio: "Fitness coach", lastPostAt: "2026-01-01T00:00:00Z" }));
  assert(!passes(rules, { followers: 5000, bio: "Daily giveaway creator", lastPostAt: recent }));
  assert(!passes(rules, { followers: 5000, bio: "Dog lover", lastPostAt: recent }));
});

Deno.test("card PNG converts to a JPEG Instagram accepts", async () => {
  const { decode } = await import("npm:fast-png@7.0.1");
  const jpeg = (await import("npm:jpeg-js@0.4.4")).default;
  const png = decode(await Deno.readFile(new URL("../../../design/card-credited-quote.png", import.meta.url)));
  const rgba = new Uint8Array(png.width * png.height * 4);
  for (let i = 0, j = 0; i < png.width * png.height; i++, j += png.channels) {
    rgba[i * 4] = png.data[j]; rgba[i * 4 + 1] = png.data[j + 1]; rgba[i * 4 + 2] = png.data[j + 2]; rgba[i * 4 + 3] = 255;
  }
  const out = jpeg.encode({ data: rgba, width: png.width, height: png.height }, 92);
  assertEquals([out.data[0], out.data[1]], [0xff, 0xd8]);
  assertEquals([png.width, png.height], [1080, 1350]);
  await Deno.writeFile("/tmp/fc-card-test.jpg", out.data);
});

Deno.test("queue learning ranks creators like the ones you message higher", async () => {
  const { learnedScore } = await import("./fc_queue.ts");
  const history = [
    ...Array(8).fill(0).map(() => ({ followers: 20000, engagement: 0.04, status: "sent" })),
    ...Array(8).fill(0).map(() => ({ followers: 900000, engagement: 0.005, status: "skipped" })),
  ];
  const liked = learnedScore(history, { followers: 35000, engagement: 0.045 });
  const disliked = learnedScore(history, { followers: 700000, engagement: 0.004 });
  assert(liked > 0.8, `liked ${liked}`);
  assert(disliked < 0.2, `disliked ${disliked}`);
  assertEquals(learnedScore([], { followers: 1, engagement: 0.1 }), 0.5);
});

# Forge Content — Product Spec

Status: planning done, build starting (Dec 15, 2026). Part of the Forge community launch (~Dec 29, 2026).

## One line
Forge Content makes ready-to-post Instagram images (and later short reels) every day for each page you run. You open it, download, copy the caption, post. About 2 minutes per page.

## Who uses it
- Zav first: his outreach pages (5 now, up to 20): Audience to Income, Side Hustle Files, AI Tool Drop, Wealth Discipline, Built From Zero.
- Then every Forge community member, for their own pages. Each user sees only their own pages and posts.

## 1. Page setup (once per account)
| Field | Notes |
|---|---|
| Name | Shown on the card, e.g. "Built From Zero" |
| Handle | Shown under the name, e.g. @builtfromzero |
| Profile picture / logo | Uploaded square image. Replaces the initials circle. No blue tick unless the page is really verified. |
| Theme | What the page posts about, in plain words |
| Reference profiles | Chosen by Zav per page: accounts that are active, performing well and posting the same kind of content. The agent studies ONLY these — it never goes looking for other accounts on its own. |
| Posts per day | Default 1 |
| Copied vs original | Default 50/50. Copied quotes must stay at or under half (see Rules). |
| Gemini image posts per week | Default 2 |
| Caption style + hashtag set | Short caption, page-specific hashtags |
| Fonts | Per page: pick a Google Font or upload a font file (.ttf/.otf) for the name and the quote |
| Card look | Per page: background colour, text colour, quote size (defaults: black, white, Inter) |
| Notes for the agent | Free text, anything Zav wants it to know: tone, topics to avoid, words to use, example lines |

## 2. Daily agent (scheduled, early morning)
1. **Research** — only the reference profiles set for that page. Data source, cheapest first:
   - **Instagram: official Business Discovery API (free).** Returns another professional account's followers, and its posts with captions, likes, comments, views and image URLs. Uses the page's own connected token (200 calls/hour per token; a page needs ~3 calls/day). Same call checks commenters (followers, bio) for the message queue.
   - **Fallback: ScrapeCreators API** (paid per request, cached results free) only for references that are personal accounts, or for TikTok/YouTube later. Its open-source skills (MIT, github.com/ScrapeCreators/social-media-research-skills) are used as the recipe for outlier-post finding.
   - **Trend radar (weekly, per niche):** last30days skill (MIT) on its free sources (Reddit, YouTube via yt-dlp, Hacker News, etc.) to spot topics rising in the niche. Topic research only — it does not pull a given account's top posts.
   - **Never:** Instaloader or any logged-in scraper on our servers or outreach accounts (blocked IPs, account bans).
    If a reference stops posting for 2+ weeks or its engagement drops hard, the agent flags it on the page so Zav can swap it (it does not replace it itself). Pulls latest posts from reference profiles. Runs every 2–3 days per profile to keep cost low. Ranks posts by engagement relative to follower count.
2. **Read quotes** — Gemini Flash-Lite (vision) on the user's own free Gemini key; Claude Haiku 5.5 as automatic fallback when the free limit runs out reads the quote text from the post image; caption text used when the quote is in the caption.
3. **Pick + write**
   - Copied: best-performing quotes, stored with the original author for the credit line.
   - Original: new lines written in the page's theme (Gemini Flash-Lite on the user's key, Haiku 5.5 fallback), based on topics/angles that perform.
   - Quote bank prevents repeats: never the same quote twice, never the same quote on two pages.
4. **Make** — quote cards are drawn by the app from the template (free). Gemini image posts generated with the user's Gemini API key and saved to storage.
5. **Caption** — short caption + hashtags in the page's style.

## 3. "Today's posts" screen
- One section per page: image, caption, hashtags.
- Buttons: Approve & schedule · Download · Copy caption · Edit text · Make a new one · Mark as posted.

## 3b. Auto-posting (official API only)
- Approved posts are published at the page's chosen time through Instagram's official Content Publishing API (Graph API) — the same route Buffer/Later use.
- Needs: each page is a Business or Creator account linked to a Facebook Page; a Meta developer app with the content-publish permission; the image at a public URL (Supabase storage).
- Zav's own pages: app in development mode with his accounts as testers — works without Meta review.
- Community members connecting their own pages: needs Meta App Review first. Until approved, members download and post by hand (or connect a scheduler like Postiz/Buffer).
- Zav approves each day's posts before they go out (one tap per page). No posting without approval.
- NEVER use unofficial login bots or anything that logs in with a password — that is what gets accounts banned.

## 4. Card design (locked)
Tweet-style card, like Raj Shamani's posts:
- 1080×1350 (4:5), pure black background
- Profile picture (circle), name (bold white), handle (grey)
- Quote in plain white text, left aligned, Inter
- Copied quotes: credit in the bottom-right corner, grey: "— Author Name"
- No blue tick, no logos of other people, no other people's photos

Samples: `design/` · Template: `templates/card.html`

## 5. Gemini image posts
- Style like illustrated quote posts (bold title, illustration, strong colour).
- Illustrations, objects and scenes only. No real people's faces or photos.

## 6. Reels (image as reel, like Raj Shamani)
- Each quote card is also exported as a reel: the same still card, 7 seconds, 1080x1920 (9:16). The 4:5 card sits on black, so it looks seamless, and the credit stays above the area Instagram's buttons cover.
- Free to make (ffmpeg, no AI). Sample: `design/reel-sample.mp4`.
- Music: Instagram's music library can only be added inside the app.
  - Posted by hand: add a trending sound in Instagram (better reach).
  - Auto-posted through the API: no Instagram library music, so either silent or a royalty-free track baked in.
  - Default: images auto-post; reels are queued for posting by hand with a trending sound. Switchable per page.
- Later: text appearing line by line, AI video (Higgsfield, uses credits).

## Rules (do / don't)
- DO credit every copied quote in the corner. DON'T post a copied quote without the author's name.
- DO keep copied quotes at or under half of a page's posts. DON'T let a page post only reposts — Instagram's April 2026 update removes aggregator accounts (mostly reposts in a 30-day window) from Explore and recommendations.
- DO auto-post only through the official Instagram API, after approval. DON'T use unofficial bots or password logins to post.
- DO keep keys (Gemini, Apify, Anthropic) as Supabase secrets. DON'T put keys in code or chat.
- DO use illustrations in Gemini images. DON'T use real faces.
- DON'T add a blue tick to any card.

## What's needed
- From Zav: each page's name, handle, profile picture; 5–10 reference profiles per page.
- Keys: Gemini API key (new), Apify + Anthropic (already used in ForgeOS). All as Supabase secrets.
- Meta developer app (planned earlier for the IG reply-alert app) with content publishing; pages switched to Business/Creator and linked to Facebook Pages.
- Tech: Supabase (same project as ForgeOS so community logins work), Vercel hosting, a daily scheduled function, storage bucket for images.

## Data (draft)
- `content_accounts` — user_id, name, handle, avatar_url, theme, settings (posts/day, copy ratio, gemini/week, caption style, hashtags)
- `content_sources` — account_id, instagram handle, last_scanned_at
- `quote_bank` — text, author (null = original), source_post_url, score, used_on (account, date)
- `content_posts` — account_id, date, type (card | gemini), quote_id, image_url, caption, hashtags, status (ready | posted)

## Build plan (~2 days)
- Day 1: page setup, card maker, "Today's posts" screen (works with hand-typed quotes).
- Day 2: daily agent (research, read quotes, write, caption) + Gemini image posts.
- Day 3: auto-posting through the official API for Zav's pages (Meta app setup, connect pages, schedule).
- After launch-critical tools: reels.

## Open items
- Exact Apify and Gemini prices — check during build.
- Real handles and avatars for the 5 pages.
- Reference profile list per page.

## App screens (v1)
Bottom nav (phone): Today · Queue · Research · Insights · Pages. Settings under the profile picture. Every action in 1–3 taps.

1. **Today (home)** — "Today: N posts ready · N need you" + Approve all. One card per post: image, caption, status (Ready / Scheduled / Posted / Post by hand). Buttons: Approve · Edit text · New one · Download · Copy caption. Reels marked "Post by hand + add a sound" with Download reel.
2. **Queue** — creators found from comments: picture, followers, engagement, last post date, which post they commented on, ready DM. Buttons: Copy DM & open Instagram · Mark sent · Skip · Save to ForgeOS. Counter "found / sent today". No Send button — sending is always by hand.
3. **Research** — pick a page: top posts, what's working, quote bank, trend alert. Buttons: Use this quote · Write one like this · Refresh.
4. **Insights** — per page: reach this week, best/worst post, copied-vs-original meter, health dot; weekly report; cost meter.
5. **Pages** — list with health dots + Add page. Page tabs: Setup (name, handle, picture, theme, agent notes, fonts, card look) · References (add, quiet-account flags) · Schedule (posts/day, times, auto-post, reels by hand/auto, copy ratio) · Connect (Connect Instagram).
6. **Settings** — Gemini key, connected accounts, morning notification time, plan.

First run (~5 min): paste Gemini key → Connect Instagram (name/handle/picture auto-fill) → add 5 references → "Make my first posts".

## Daily automation (user's timezone)
- 2 AM research refresh (each reference every 2–3 days, free API)
- 4 AM pick/write quotes, render cards + reels, captions → Today
- 8 AM one notification: "N posts ready — approve?"
- Posting times: approved images auto-post (official API); reels wait for posting by hand
- Hourly: new comments → free check → Queue
- Sunday: weekly report + next week's posts to approve in one go
- Nothing posts without approval.

## Models and cost (decided)
- Text + reading quotes: Gemini Flash-Lite on each user's OWN free Gemini key (500 requests/day covers ~30 pages). Automatic fallback: Claude Haiku 5.5. Never rely on free tiers alone.
- Quote cards + reels: drawn by the app, free. No Canva.
- Gemini image posts: OFF by default; a page turns them on only with the user's own key (paid per image).
- Research: Instagram's official Business Discovery API (free); ScrapeCreators only as backup.
- Fixed cost: Supabase Pro (~$25/month) + a few dollars of Haiku fallback.
- FreeLLMAPI is NOT used (personal use only, must not be exposed publicly).

## Feature roadmap (all agreed ideas)
| # | Feature | When |
|---|---|---|
| 1 | **Commenters → message queue:** free official-API check first (followers, bio, posted recently), only passing creators get an AI DM draft; daily cap per page (e.g. 30); queue, not Pipeline; DMs sent by hand | Right after launch |
| 2 | **One-tap morning approval** on the phone for all pages | Launch |
| 3 | **Agent learns from your own results:** reach, saves, shares per post → does more of what works; weekly report (best, worst, what's changing) | Launch (basic tracking), learning after |
| 4 | **Account safety guard:** copied-vs-original meter (launch), slow ramp for new pages, alert on sudden reach drop | Launch (meter), rest after |
| 5 | **Plan the whole week:** Sunday batch of 7 days, approve in one sitting on a calendar | Right after launch |
| 6 | **Carousel posts:** "5 lessons from…" slides in the same plain style | After launch |
| 7 | **Trend alert:** topic rising across several reference accounts → priority posts | Later |
| 8 | **Link page per Instagram page** with tracking: visits and sign-ups to the Whop community per page | Right after launch |
| 9 | **Proven templates from the whole community** (shared without names) | After 50+ members |
| 10 | **Strong pages post more:** reach above its 2-week average → 2 posts/day and the best quotes first; back to 1 when reach drops | Launch |
| 11 | **Shared research cache:** a reference account used by many members is pulled once and reused | Launch |
| 12 | **Members bring their own Gemini key** | Launch |
| 13 | **Best time to post per page** from its own insights; auto-posting uses it | After launch |
| 14 | **Starter kit for new pages:** 3 pinned posts + a bio so the page looks real before its first DM | After launch |

Dropped: running creators' daily content as part of a deal (Forge only helps creators with monetization).

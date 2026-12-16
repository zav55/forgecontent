You are building **Forge Content** in this repo (zav55/forgecontent). Read `docs/SPEC.md` fully before writing any code — it is the source of truth. Also look at `design/` (locked card design) and `templates/card.html` (card template).

## What it is
A mobile-first web app that makes daily Instagram posts (plain tweet-style quote cards + 7-second still reels) for each Instagram page a user runs, studies reference accounts through Instagram's official API, and queues creators who comment for hand-sent DMs. Part of the Forge community (launch ~Dec 29, 2026). Users: me (Zav) first, then community members — every user sees only their own data.

## Stack (keep it simple)
- Frontend: Vite + React + TypeScript, deployed on Vercel as its own project. Mobile-first.
- Backend: the SAME Supabase project ForgeOS uses (`vlemfxzahhvrkegdorpp`). Prefix every new table, bucket and edge function with `fc_` so nothing collides with ForgeOS. Row-level security on every table, scoped to the user.
- Login: first check how zav55/forgeos signs users in (HMAC-signed session token in `localStorage.forgeos_session_token`) and reuse it if you can. If you can't, stop and tell me before choosing another auth.
- Scheduled jobs: Supabase edge functions + pg_cron.
- Card images: rendered server-side in an edge function (satori + resvg-wasm, Inter font bundled) to PNG in a public `fc_posts` storage bucket, so auto-posting and phone approval work without the app open. Must match `templates/card.html` exactly: 1080×1350, black, avatar circle, name, grey handle, white quote, grey "— Author" bottom-right only for copied quotes.
- Reels: rendered in the browser (canvas + MediaRecorder, mp4 if supported, else webm) — card on black 1080×1920, 7 seconds, no audio.
- AI text work (read quote text from images, write original lines, captions, DM drafts): Gemini Flash-Lite with the USER's own Gemini key (stored encrypted, never sent to the browser after saving). Fallback when their quota runs out: Claude Haiku 5.5 (`claude-haiku-5-5`) with the ForgeOS Anthropic key from Supabase secrets.
- Instagram: official Instagram API with Facebook Login only — Business Discovery (reference accounts + commenter checks), Content Publishing (auto-post), comments. My Meta developer app is not set up yet; build against the documented API and give me the exact setup steps.

## UI
Dark purple theme, Inter font, gradient buttons (`--p:#7b5cf6`, `--p2:#22d3ee`). Calm, simple, few numbers per screen, every action in 1–3 taps. Bottom nav: Today · Queue · Research · Insights · Pages. Screens and buttons exactly as in "App screens (v1)" in the spec.

## Build in phases. Stop after each phase, show me how to test it, list any secrets or setup I must do, and wait for my OK.
1. **Phase 1 — usable by hand:** tables, login, Pages (Setup tab: name, handle, picture upload, theme, agent notes, fonts, card look), card renderer, Today screen. I can type a quote (+ optional author) and get the card, the reel, Download, Copy caption, Edit text.
2. **Phase 2 — the agent:** References tab, research via Business Discovery (each reference every 2–3 days; shared cache so a reference used by many users is pulled once), outlier ranking (engagement vs followers), quote reading + quote bank (no repeats, never the same quote on two pages), original lines, captions + hashtags, copied-vs-original ratio (default 50/50, copied never above half), 4 AM daily job, Research screen, "New one" button.
3. **Phase 3 — Instagram connect + posting + Queue:** Connect Instagram, Approve / Approve all, auto-post approved images at the page's times, reels stay "post by hand", hourly comment check → free Business Discovery check against my rules → Queue with ready DM, daily cap per page.
4. **Phase 4 — Insights (launch items from the spec's Feature roadmap):** reach per page, best/worst post, copied-vs-original meter, health dot, weekly report, cost meter, 8 AM notification, strong pages move to 2 posts a day.

5. **Phase 5 — after launch (only after my OK):** the roadmap items marked "Right after launch" (week planner, link page per Instagram page, full commenter-queue learning), then "After launch" and "Later" items in order.

Gemini image posts are OFF by default; a page turns them on only with the user's own Gemini key.

## Rules (do / don't)
- DO read existing files before changing them. DON'T add features that aren't in the spec.
- DO keep every key in Supabase secrets. DON'T put keys in code or the browser.
- DO post only through the official API and only after approval. DON'T build any auto-DM, password login, or unofficial scraper (no Instaloader, no instagrapi).
- DO credit every copied quote. DON'T ever let copied posts go above half of a page's posts.
- DON'T touch ForgeOS tables or functions.
- DO commit to a branch per phase and open a PR; DON'T push to main directly.
- DO write a `CLAUDE.md` in this repo with how to run, deploy and test it.

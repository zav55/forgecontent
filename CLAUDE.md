# Forge Content — working notes for Claude

Source of truth: `docs/SPEC.md` (product) and `docs/BUILD_PROMPT.md` (stack, phases, rules).
Locked card design: `design/` + `templates/card.html`. Don't change the card without the owner.

## Stack
- Frontend: Vite + React + TypeScript in `src/`, mobile-first, deployed to Vercel as its own project.
- Backend: the ForgeOS Supabase project `vlemfxzahhvrkegdorpp`. Every table, bucket, policy, function
  and edge function we add starts with `fc_`. Never read-modify or deploy a ForgeOS table/function.
- Login: reuses ForgeOS's login as-is (`src/lib/auth.ts`): inside Whop → ForgeOS `whop-auth`; in a
  browser → Supabase 6-digit email code → ForgeOS `verify-email`. Both return the HMAC-signed
  `forgeos_session_token` (kept in localStorage). Edge functions check it with
  `supabase/functions/_shared/fc_auth.ts` (same `SESSION_SIGNING_SECRET` as ForgeOS).
  Row-level security on every table scopes rows to `auth.uid()`.
- Cards: `_shared/fc_card.ts` (satori + resvg-wasm, Inter bundled in `_shared/fc_assets`) → PNG in the
  public `fc_posts` bucket. Layout lives in `_shared/fc_card_layout.ts` (pure, shared with the app and
  `scripts/card_test.ts`). Instagram gets a JPEG made at publish time (`fc_publish.ts`).
- Edge functions: `fc_render` (draw a card), `fc_agent` (cron tick + every app action; extra actions in
  `fc_agent/hooks.ts`), `fc_ig_callback` (Facebook Login redirect), `fc_link` (public bio-link page).
  Shared modules in `supabase/functions/_shared/fc_*.ts`: agent core, AI (Gemini on the user's key →
  Claude Haiku 5.5 fallback), Instagram Graph, publishing, Queue, insights, roadmap items.
- Jobs: pg_cron calls `fc_agent` hourly (`tick` fans out per page in each user's time zone: 2 AM
  research, 3 AM stats, 4 AM posts, Sunday week plan + report, morning push) and every 5 min (`publish`).
- Reels: in the browser (`src/lib/reel.ts`, canvas + MediaRecorder, 1080×1920, 7 s, no audio).

## UI rules (owner's request)
- Black and white only, Deal Rooms / Forge Creators design language: Inter text, Plus Jakarta Sans
  headings, DM Mono numbers, weights 400–600, sentence case, hairline borders, 10–16px corners.
- One white (primary) button per view; everything else grey-outline or ghost.
- Motion is smooth and short (`--ease`, `--spring` in `src/styles.css`); respect reduced motion.
- 44px touch targets, every action in 1–3 taps, loading/empty/error states in plain words.
- The card itself is NOT UI: it follows the locked design (incl. the initials circle colour).

## Run
```bash
npm install
cp .env.example .env.local   # fill VITE_SUPABASE_ANON_KEY (public anon key)
npm run dev                  # http://localhost:5173
npm run card:test            # renders sample cards to out/ with the edge function's layout
npm run build                # typecheck + production build
```
Typecheck the edge function: `deno check supabase/functions/fc_render/index.ts`.

## Deploy
- Database: apply `supabase/migrations/*.sql` in order (Supabase SQL editor, or `supabase db push`
  only after checking it won't touch ForgeOS migrations — prefer the SQL editor).
- Edge functions, always by name (never a bare `supabase functions deploy`):
  `supabase functions deploy fc_render fc_agent fc_ig_callback fc_link --project-ref vlemfxzahhvrkegdorpp`
  (`supabase/config.toml` bundles the fonts + resvg.wasm as static files).
- Every secret, the Meta app and Vercel: see `docs/SETUP.md` (its Status section says what is live).
- Without the CLI: `fc_agent` is deployed as `import "https://raw.githubusercontent.com/zav55/forgecontent/<commit>/supabase/functions/fc_agent/index.ts"`
  (repo is public); smaller functions are deployed with their files. Card assets fall back to pinned URLs,
  internal secrets to Vault (`public.fc_secret`). Self-tests: call `fc_agent` with the cron header and
  `{"action":"selftest_render"}` / `{"action":"selftest_ai"}` (e.g. via `net.http_post` reading the Vault secret).
- Frontend: Vercel project pointed at this repo; env `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`.

## Test
- `npm run build` and `npm run card:test` must pass; compare `out/*.png` with `design/`.
- `deno check supabase/functions/*/index.ts` and
  `deno test --allow-env --allow-read --allow-write --allow-net supabase/functions/_shared/fc_test.ts`.
- Manual: sign in → Pages → Add page → Today → New card → Download / Copy caption / Edit / Download reel.

## Rules
- Keys only in Supabase secrets; never in code or the browser.
- Post only through the official Instagram API and only after approval. No auto-DM, no password
  logins, no unofficial scrapers.
- Credit every copied quote; copied posts never above half of a page's posts.
- One branch + PR per phase; never push to main.

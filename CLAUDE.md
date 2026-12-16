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
- Cards: `supabase/functions/fc_render` (satori + resvg-wasm, Inter bundled) → PNG in the public
  `fc_posts` bucket. Layout lives in `fc_render/card.ts` (pure, shared with `scripts/card_test.ts`).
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
  `supabase functions deploy fc_render --project-ref vlemfxzahhvrkegdorpp`
  (`supabase/config.toml` bundles the fonts + resvg.wasm as static files).
- Frontend: Vercel project pointed at this repo; env `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`.

## Test
- `npm run build` and `npm run card:test` must pass; compare `out/*.png` with `design/`.
- Manual: sign in → Pages → Add page → Today → New card → Download / Copy caption / Edit / Download reel.

## Rules
- Keys only in Supabase secrets; never in code or the browser.
- Post only through the official Instagram API and only after approval. No auto-DM, no password
  logins, no unofficial scrapers.
- Credit every copied quote; copied posts never above half of a page's posts.
- One branch + PR per phase; never push to main.

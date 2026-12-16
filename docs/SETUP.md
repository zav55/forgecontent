# Forge Content — setup (your side work)

Everything below is done once. Order matters: 1 → 7.

## 1. Merge the pull requests
Merge in order: #1 → #2 → #3 → #4 → #5 (each one builds on the one before).

## 2. Supabase secrets (project `vlemfxzahhvrkegdorpp`)
Already set for ForgeOS, reused as they are: `SESSION_SIGNING_SECRET`, `ANTHROPIC_API_KEY`.

New ones (Dashboard → Edge Functions → Secrets, or `supabase secrets set NAME=value --project-ref vlemfxzahhvrkegdorpp`):

| Secret | What to put |
|---|---|
| `FC_ENCRYPTION_KEY` | A long random string (`openssl rand -base64 48`). Encrypts Gemini keys and Instagram tokens. Never change it after users connect. |
| `FC_CRON_SECRET` | Another random string (`openssl rand -hex 32`). |
| `FC_APP_URL` | The Vercel address, e.g. `https://content.forge.app` (no trailing slash). |
| `FC_META_APP_ID` / `FC_META_APP_SECRET` | From the Meta app (step 5). |
| `FC_VAPID_PUBLIC_KEY` / `FC_VAPID_PRIVATE_KEY` | `npx web-push generate-vapid-keys` |
| `FC_VAPID_SUBJECT` | `mailto:` + your support email |

Optional: `FC_GRAPH_VERSION` (default `v24.0`), `FC_GEMINI_MODEL` (default `gemini-flash-lite-latest`), `FC_GEMINI_IMAGE_MODEL` (default `gemini-2.5-flash-image`), `FC_GEMINI_IMAGE_COST` (default `0.039`, for the cost meter).

## 3. Database
1. Dashboard → Database → Extensions: turn on **pg_cron** and **pg_net**.
2. Dashboard → Project Settings → Vault: add two secrets:
   - `fc_project_url` = `https://vlemfxzahhvrkegdorpp.supabase.co`
   - `fc_cron_secret` = the same value as `FC_CRON_SECRET`
3. SQL editor: run the files in `supabase/migrations/` in order (`20261216…` to `20261221…`). (Already applied to the live project on Dec 16, 2026.) They only add `fc_` tables, buckets, policies and two cron jobs (`fc_agent_tick`, `fc_publish`, plus `fc_templates`). Don't use `supabase db push`, because it would also try to apply ForgeOS's migration history.

## 4. Edge functions
```bash
supabase functions deploy fc_render fc_agent fc_ig_callback fc_link --project-ref vlemfxzahhvrkegdorpp
```
Always deploy by name. `supabase/config.toml` bundles the fonts and the image engine, and turns the JWT check off for the three functions that are called without a login (cron, Facebook redirect, public link page).

## 5. Meta app (Instagram API with Facebook Login)
1. developers.facebook.com → **My Apps → Create app** → use case **Other** → type **Business** → name it "Forge Content".
2. Add the products **Facebook Login for Business** and **Instagram** (Instagram API with Facebook Login).
3. Facebook Login → Settings → **Valid OAuth Redirect URIs**:
   `https://vlemfxzahhvrkegdorpp.supabase.co/functions/v1/fc_ig_callback`
   (Client OAuth login: on. Web OAuth login: on. Enforce HTTPS: on.)
4. App settings → Basic: add your Vercel domain under App domains, a Privacy Policy URL and a Data Deletion Instructions URL (you can reuse the ForgeOS ones), then copy the **App ID** and **App secret** into `FC_META_APP_ID` / `FC_META_APP_SECRET`.
5. App roles → Roles: make sure your own Facebook account is an admin. In **Development mode** the app works for role holders without App Review, which covers your own pages.
6. For each of your Instagram pages: switch to **Professional** (Business or Creator) and link it to a **Facebook Page** you manage.
7. Permissions the app asks for: `instagram_basic`, `instagram_content_publish`, `instagram_manage_comments`, `instagram_manage_insights`, `pages_show_list`, `pages_read_engagement`, `business_management`.
8. For community members: submit those permissions for **App Review** (with a screencast of Connect → Approve → post), complete **Business Verification**, then switch the app to **Live**. Until then, members download and post by hand.

## 6. Vercel
New project from `zav55/forgecontent` (framework: Vite). Environment variables:
- `VITE_SUPABASE_URL` = `https://vlemfxzahhvrkegdorpp.supabase.co`
- `VITE_SUPABASE_ANON_KEY` = the project's public anon key (the one ForgeOS uses)
- `VITE_VAPID_PUBLIC_KEY` = the same value as `FC_VAPID_PUBLIC_KEY`

Optional: add the Vercel address as an app in Whop, so members inside Whop are signed in automatically (Forge Content reuses ForgeOS's `whop-auth`).

## 7. First run (about 5 minutes)
Sign in with your Forge email → Settings: paste your Gemini key (free from aistudio.google.com) → Pages → Connect Instagram (pages are created and filled in for you) → add 5 references per page → Today → **Make my posts**.

## Not done here (needs your OK or ForgeOS changes)
- **Save to ForgeOS** in the Queue saves the creator in Forge Content, copies their details and opens ForgeOS. A direct import needs a small endpoint in ForgeOS (left alone on purpose: "don't touch ForgeOS").
- **Link page sign-ups**: visits and clicks are counted. Sign-ups are counted by Whop when each page's button uses that page's Whop affiliate link.
- **Community templates** start once 50+ members have pages.

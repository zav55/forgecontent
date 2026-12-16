-- Forge Content — phase 2: the agent (references, shared research cache, quote bank, settings, usage).

-- Page settings the agent uses (Setup + Schedule tabs).
alter table public.fc_pages
  add column posts_per_day   int     not null default 1   check (posts_per_day between 1 and 3),
  add column copy_ratio      numeric not null default 0.5 check (copy_ratio between 0 and 0.5), -- copied never above half
  add column caption_style   text    not null default ''  check (char_length(caption_style) <= 500),
  add column hashtags        text    not null default ''  check (char_length(hashtags) <= 600),
  add column gemini_images   boolean not null default false,                                       -- off by default
  add column gemini_per_week int     not null default 2   check (gemini_per_week between 0 and 7);

-- Gemini image posts; 'by_hand' etc. stay as in phase 1.
alter table public.fc_posts drop constraint fc_posts_kind_check;
alter table public.fc_posts add constraint fc_posts_kind_check check (kind in ('card', 'gemini'));
alter table public.fc_posts add column quote_id uuid;
alter table public.fc_posts add column made_by text not null default 'hand' check (made_by in ('hand', 'agent'));

-- One row per user. The Gemini key is encrypted (FC_ENCRYPTION_KEY) and never readable from the browser.
create table public.fc_settings (
  user_id          uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  timezone         text not null default 'UTC' check (char_length(timezone) <= 64),
  gemini_key_enc   text,
  gemini_key_hint  text,                                    -- last 4 characters, for display
  gemini_blocked_until timestamptz,                         -- free quota ran out: use the fallback until then
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create trigger fc_settings_touch before update on public.fc_settings for each row execute function public.fc_touch_updated_at();
alter table public.fc_settings enable row level security;
create policy fc_settings_own on public.fc_settings for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
revoke all on public.fc_settings from anon, authenticated;
grant select (user_id, timezone, gemini_key_hint, created_at, updated_at) on public.fc_settings to authenticated;
grant insert (timezone) on public.fc_settings to authenticated;
grant update (timezone) on public.fc_settings to authenticated;

-- Instagram accounts the user connected (filled by the connect flow). Tokens encrypted, never sent to the browser.
create table public.fc_ig_accounts (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users(id) on delete cascade,
  page_id      uuid unique references public.fc_pages(id) on delete set null,
  ig_user_id   text not null,
  username     text not null,
  name         text not null default '',
  picture_url  text,
  followers    int,
  fb_page_id   text,
  token_enc    text not null,
  status       text not null default 'ok' check (status in ('ok', 'broken')),
  connected_at timestamptz not null default now(),
  unique (user_id, ig_user_id)
);
alter table public.fc_ig_accounts enable row level security;
create policy fc_ig_accounts_select on public.fc_ig_accounts for select to authenticated using (user_id = (select auth.uid()));
create policy fc_ig_accounts_delete on public.fc_ig_accounts for delete to authenticated using (user_id = (select auth.uid()));
revoke all on public.fc_ig_accounts from anon, authenticated;
grant select (id, user_id, page_id, ig_user_id, username, name, picture_url, followers, status, connected_at) on public.fc_ig_accounts to authenticated;
grant delete on public.fc_ig_accounts to authenticated;

-- Reference accounts chosen per page. The agent studies only these.
create table public.fc_references (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  page_id    uuid not null references public.fc_pages(id) on delete cascade,
  username   text not null check (username ~ '^[a-z0-9._]{1,30}$'),
  flag       text check (flag in ('quiet', 'dropping', 'not_found', 'personal')), -- set by the agent; the user decides to swap
  created_at timestamptz not null default now(),
  unique (page_id, username)
);
create index fc_references_user_idx on public.fc_references(user_id);
create index fc_references_username_idx on public.fc_references(username);
alter table public.fc_references enable row level security;
create policy fc_references_select on public.fc_references for select to authenticated using (user_id = (select auth.uid()));
create policy fc_references_delete on public.fc_references for delete to authenticated using (user_id = (select auth.uid()));
create policy fc_references_insert on public.fc_references for insert to authenticated with check (
  user_id = (select auth.uid())
  and exists (select 1 from public.fc_pages p where p.id = page_id and p.user_id = (select auth.uid()))
);
revoke all on public.fc_references from anon, authenticated;
grant select, delete on public.fc_references to authenticated;
grant insert (page_id, username) on public.fc_references to authenticated;

-- Shared research cache: one row per public professional account, pulled once and reused by every member.
create table public.fc_ref_accounts (
  username     text primary key,
  ig_user_id   text,
  name         text,
  picture_url  text,
  followers    int,
  status       text not null default 'ok' check (status in ('ok', 'not_found', 'personal')),
  last_post_at timestamptz,
  fetched_at   timestamptz
);
create table public.fc_ref_posts (
  ig_media_id  text primary key,
  username     text not null references public.fc_ref_accounts(username) on delete cascade,
  permalink    text,
  caption      text,
  media_type   text,
  media_url    text,
  likes        int not null default 0,
  comments     int not null default 0,
  views        int,
  posted_at    timestamptz,
  score        numeric not null default 0,  -- engagement vs followers, relative to the account's own median (outlier factor)
  read_at      timestamptz,                 -- quote reading done (shared: read once for everyone)
  is_quote     boolean,
  quote        text,
  quote_author text
);
create index fc_ref_posts_user_idx on public.fc_ref_posts(username, posted_at desc);
alter table public.fc_ref_accounts enable row level security;
alter table public.fc_ref_posts enable row level security;
-- Members read cache rows only for accounts they reference. Writes: service role only.
create policy fc_ref_accounts_read on public.fc_ref_accounts for select to authenticated using (
  exists (select 1 from public.fc_references r where r.username = fc_ref_accounts.username and r.user_id = (select auth.uid())));
create policy fc_ref_posts_read on public.fc_ref_posts for select to authenticated using (
  exists (select 1 from public.fc_references r where r.username = fc_ref_posts.username and r.user_id = (select auth.uid())));
revoke all on public.fc_ref_accounts, public.fc_ref_posts from anon, authenticated;
grant select on public.fc_ref_accounts, public.fc_ref_posts to authenticated;

-- Quote bank, per user. norm = lower-cased letters/digits only: the same quote never appears twice,
-- which also means never on two pages.
create table public.fc_quotes (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references auth.users(id) on delete cascade,
  page_id       uuid references public.fc_pages(id) on delete cascade,
  text          text not null check (char_length(text) between 1 and 600),
  norm          text not null,
  author        text,                       -- null = original line
  origin        text not null check (origin in ('copied', 'original')),
  source_username text,
  source_url    text,
  score         numeric not null default 0,
  status        text not null default 'bank' check (status in ('bank', 'used', 'skipped')),
  used_post_id  uuid references public.fc_posts(id) on delete set null,
  created_at    timestamptz not null default now(),
  unique (user_id, norm)
);
create index fc_quotes_page_idx on public.fc_quotes(page_id, status, score desc);
alter table public.fc_quotes enable row level security;
create policy fc_quotes_select on public.fc_quotes for select to authenticated using (user_id = (select auth.uid()));
create policy fc_quotes_update on public.fc_quotes for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
revoke all on public.fc_quotes from anon, authenticated;
grant select on public.fc_quotes to authenticated;
grant update (status) on public.fc_quotes to authenticated;
alter table public.fc_posts add constraint fc_posts_quote_fk foreign key (quote_id) references public.fc_quotes(id) on delete set null;

-- AI and API usage, for the cost meter.
create table public.fc_usage (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references auth.users(id) on delete cascade,
  day        date not null default current_date,
  provider   text not null check (provider in ('gemini', 'claude', 'gemini_image', 'instagram')),
  task       text not null,
  calls      int not null default 1,
  in_tokens  int not null default 0,
  out_tokens int not null default 0,
  cost_usd   numeric not null default 0
);
create index fc_usage_user_day_idx on public.fc_usage(user_id, day);
alter table public.fc_usage enable row level security;
create policy fc_usage_select on public.fc_usage for select to authenticated using (user_id = (select auth.uid()));
revoke all on public.fc_usage from anon, authenticated;
grant select on public.fc_usage to authenticated;

-- Agent runs per page per day (so the 4 AM job never makes a day twice).
create table public.fc_runs (
  user_id  uuid not null references auth.users(id) on delete cascade,
  page_id  uuid not null references public.fc_pages(id) on delete cascade,
  for_date date not null,
  kind     text not null check (kind in ('make', 'research')),
  ran_at   timestamptz not null default now(),
  note     text,
  primary key (page_id, for_date, kind)
);
alter table public.fc_runs enable row level security;
create policy fc_runs_select on public.fc_runs for select to authenticated using (user_id = (select auth.uid()));
revoke all on public.fc_runs from anon, authenticated;
grant select on public.fc_runs to authenticated;

-- Hourly agent tick (2 AM research, 4 AM posts in each user's own time zone).
-- Needs the pg_cron and pg_net extensions and two Vault secrets: fc_project_url, fc_cron_secret.
create extension if not exists pg_cron;
create extension if not exists pg_net;
create or replace function public.fc_call(fn text, body jsonb default '{}'::jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'fc_project_url') || '/functions/v1/' || fn,
    headers := jsonb_build_object('content-type', 'application/json',
      'x-fc-cron', (select decrypted_secret from vault.decrypted_secrets where name = 'fc_cron_secret')),
    body := body,
    timeout_milliseconds := 5000);
end $$;
revoke all on function public.fc_call(text, jsonb) from public, anon, authenticated;
select cron.schedule('fc_agent_tick', '2 * * * *', $$select public.fc_call('fc_agent', '{"action":"tick"}')$$);

-- "What's working" notes per page, written by the research run.
create table public.fc_page_notes (
  page_id    uuid primary key references public.fc_pages(id) on delete cascade,
  user_id    uuid not null references auth.users(id) on delete cascade,
  working    jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.fc_page_notes enable row level security;
create policy fc_page_notes_select on public.fc_page_notes for select to authenticated using (user_id = (select auth.uid()));
revoke all on public.fc_page_notes from anon, authenticated;
grant select on public.fc_page_notes to authenticated;

-- Hard rule: copied posts never above half of a page's posts in any 30-day window
-- (the first post of a new page may be copied). Applies to the app, the agent and hand edits alike.
create or replace function public.fc_copy_guard() returns trigger
language plpgsql set search_path = '' as $$
declare c int; t int;
begin
  if new.author is null then return new; end if;
  select count(*) filter (where author is not null), count(*) into c, t
    from public.fc_posts
   where page_id = new.page_id and id <> new.id and for_date between new.for_date - 29 and new.for_date;
  if c + 1 > greatest(1, floor((t + 1) / 2.0)) then
    raise exception 'fc_copied_limit: copied posts would go above half of this page''s posts' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger fc_posts_copy_guard before insert or update of author, for_date, page_id on public.fc_posts
  for each row execute function public.fc_copy_guard();

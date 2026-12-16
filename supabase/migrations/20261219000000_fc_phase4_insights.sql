-- Forge Content — phase 4: insights, weekly report, morning notification.

-- Per-post results from Instagram (pulled daily for posts from the last 14 days).
create table public.fc_post_stats (
  post_id    uuid primary key references public.fc_posts(id) on delete cascade,
  user_id    uuid not null references auth.users(id) on delete cascade,
  page_id    uuid not null references public.fc_pages(id) on delete cascade,
  reach      int not null default 0,
  likes      int not null default 0,
  comments   int not null default 0,
  saves      int not null default 0,
  shares     int not null default 0,
  views      int,
  fetched_at timestamptz not null default now()
);
create index fc_post_stats_page_idx on public.fc_post_stats(page_id, reach desc);

-- Account-level reach per day (and follower count on the day it was pulled).
create table public.fc_page_days (
  page_id   uuid not null references public.fc_pages(id) on delete cascade,
  day       date not null,
  user_id   uuid not null references auth.users(id) on delete cascade,
  reach     int,
  followers int,
  primary key (page_id, day)
);

-- Sunday report per user.
create table public.fc_reports (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users(id) on delete cascade,
  week_start date not null,
  body       jsonb not null,
  created_at timestamptz not null default now(),
  unique (user_id, week_start)
);

-- Web Push subscriptions for the morning notification.
create table public.fc_push_subs (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  endpoint   text not null unique check (endpoint ~ '^https://'),
  p256dh     text not null,
  auth       text not null,
  created_at timestamptz not null default now()
);

alter table public.fc_settings
  add column notify_on   boolean not null default false,
  add column notify_hour int not null default 8 check (notify_hour between 0 and 23);
grant select (notify_on, notify_hour) on public.fc_settings to authenticated;
grant update (notify_on, notify_hour) on public.fc_settings to authenticated;

do $$ declare t text; begin
  foreach t in array array['fc_post_stats', 'fc_page_days', 'fc_reports'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy %I on public.%I for select to authenticated using (user_id = (select auth.uid()))', t || '_select', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
  end loop;
end $$;

alter table public.fc_push_subs enable row level security;
create policy fc_push_subs_own on public.fc_push_subs for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
revoke all on public.fc_push_subs from anon, authenticated;
grant select, delete on public.fc_push_subs to authenticated;
grant insert (endpoint, p256dh, auth) on public.fc_push_subs to authenticated;

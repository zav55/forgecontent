-- Forge Content — phase 3: Instagram connect, approval + auto-posting, commenter Queue.

alter table public.fc_pages
  add column post_times text[] not null default '{09:00}'
    check (cardinality(post_times) between 1 and 3 and array_to_string(post_times, ',') ~ '^([01][0-9]|2[0-3]):[0-5][0-9](,([01][0-9]|2[0-3]):[0-5][0-9])*$'),
  add column auto_post  boolean not null default true,
  add column reels_mode text not null default 'by_hand' check (reels_mode in ('by_hand', 'auto')),
  add column dm_cap     int not null default 30 check (dm_cap between 0 and 100);

alter table public.fc_posts drop constraint fc_posts_status_check;
alter table public.fc_posts add constraint fc_posts_status_check
  check (status in ('ready', 'scheduled', 'publishing', 'posted', 'by_hand', 'failed'));
alter table public.fc_posts
  add column scheduled_at  timestamptz,
  add column approved_at   timestamptz,
  add column posted_at     timestamptz,
  add column ig_media_id   text,
  add column permalink     text,
  add column post_error    text,
  add column reel_path     text,
  add column reel_url      text,
  add column reel_status   text not null default 'by_hand' check (reel_status in ('by_hand', 'scheduled', 'processing', 'posted', 'failed')),
  add column reel_container text,
  add column reel_media_id text;
create index fc_posts_publish_idx on public.fc_posts(status, scheduled_at);
create index fc_posts_reel_idx on public.fc_posts(reel_status, scheduled_at);
-- The browser may mark a post as posted by hand, or take an approval back; scheduling goes through fc_agent.
create or replace function public.fc_status_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.status is distinct from old.status and current_user = 'authenticated'
     and not (new.status in ('posted', 'by_hand') or (new.status = 'ready' and old.status in ('scheduled', 'by_hand', 'failed'))) then
    raise exception 'fc_status: not allowed from the app' using errcode = 'P0001';
  end if;
  if new.status = 'ready' and old.status = 'scheduled' then new.scheduled_at = null; new.approved_at = null; end if;
  if new.status = 'posted' and old.status <> 'posted' and new.posted_at is null then new.posted_at = now(); end if;
  return new;
end $$;
create trigger fc_posts_status_guard before update of status on public.fc_posts for each row execute function public.fc_status_guard();

-- Commenter rules + DM style, per user.
alter table public.fc_settings
  add column queue_rules jsonb not null default '{"min_followers":1000,"max_followers":500000,"active_days":14,"bio_include":"","bio_skip":""}'::jsonb,
  add column dm_notes text not null default '' check (char_length(dm_notes) <= 1000);
grant select (queue_rules, dm_notes) on public.fc_settings to authenticated;
grant update (queue_rules, dm_notes) on public.fc_settings to authenticated;

-- Creators found in comments who passed the check. Sending is always by hand: there is no send button.
create table public.fc_queue (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references auth.users(id) on delete cascade,
  page_id       uuid not null references public.fc_pages(id) on delete cascade,
  username      text not null,
  name          text,
  picture_url   text,
  followers     int,
  engagement    numeric,          -- average (likes + comments) / followers over recent posts
  last_post_at  timestamptz,
  bio           text,
  comment_text  text,
  comment_id    text,
  post_id       uuid references public.fc_posts(id) on delete set null,
  post_permalink text,
  dm_text       text not null default '' check (char_length(dm_text) <= 1000),
  status        text not null default 'new' check (status in ('new', 'sent', 'skipped', 'saved')),
  score         numeric,          -- phase 5: how well this matches who you usually message
  created_at    timestamptz not null default now(),
  acted_at      timestamptz,
  unique (user_id, username)
);
create index fc_queue_user_idx on public.fc_queue(user_id, status, created_at desc);
alter table public.fc_queue enable row level security;
create policy fc_queue_select on public.fc_queue for select to authenticated using (user_id = (select auth.uid()));
create policy fc_queue_update on public.fc_queue for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
revoke all on public.fc_queue from anon, authenticated;
grant select on public.fc_queue to authenticated;
grant update (status, dm_text, acted_at) on public.fc_queue to authenticated;

create table public.fc_seen_comments (
  comment_id text primary key,
  user_id    uuid not null references auth.users(id) on delete cascade,
  seen_at    timestamptz not null default now()
);
alter table public.fc_seen_comments enable row level security; -- service role only

-- Reels made in the browser and uploaded for auto-posting (mp4 only; Instagram does not take webm).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('fc_reels', 'fc_reels', true, 52428800, array['video/mp4']) on conflict (id) do nothing;
create policy fc_reels_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'fc_reels' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy fc_reels_delete on storage.objects for delete to authenticated
  using (bucket_id = 'fc_reels' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- Publish approved posts every 5 minutes.
select cron.schedule('fc_publish', '*/5 * * * *', $$select public.fc_call('fc_agent', '{"action":"publish"}')$$);

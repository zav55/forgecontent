-- Forge Content — phase 5: roadmap items after launch.

-- Right after launch ─────────────────────────────────────────────

-- #8 Link page per Instagram page, with visit and click counts.
create table public.fc_links (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  page_id    uuid not null unique references public.fc_pages(id) on delete cascade,
  slug       text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$'),
  title      text not null default '' check (char_length(title) <= 80),
  bio        text not null default '' check (char_length(bio) <= 300),
  buttons    jsonb not null default '[]'::jsonb, -- [{ "label": "Join Forge", "url": "https://whop.com/..." }], max 6
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (jsonb_typeof(buttons) = 'array' and jsonb_array_length(buttons) <= 6)
);
create trigger fc_links_touch before update on public.fc_links for each row execute function public.fc_touch_updated_at();
create table public.fc_link_stats (
  link_id uuid not null references public.fc_links(id) on delete cascade,
  day     date not null default current_date,
  button  int  not null default -1,   -- -1 = page visit, 0..5 = a button click
  count   int  not null default 0,
  primary key (link_id, day, button)
);
alter table public.fc_links enable row level security;
alter table public.fc_link_stats enable row level security;
create policy fc_links_own on public.fc_links for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid())
    and exists (select 1 from public.fc_pages p where p.id = page_id and p.user_id = (select auth.uid())));
create policy fc_link_stats_select on public.fc_link_stats for select to authenticated
  using (exists (select 1 from public.fc_links l where l.id = link_id and l.user_id = (select auth.uid())));
revoke all on public.fc_links, public.fc_link_stats from anon, authenticated;
grant select, delete on public.fc_links to authenticated;
grant insert (page_id, slug, title, bio, buttons) on public.fc_links to authenticated;
grant update (slug, title, bio, buttons) on public.fc_links to authenticated;
grant select on public.fc_link_stats to authenticated;
-- Counting is done by the public fc_link function (service role) through this one function.
create or replace function public.fc_link_hit(l uuid, b int) returns void
language sql security definer set search_path = '' as $$
  insert into public.fc_link_stats (link_id, day, button, count) values (l, current_date, b, 1)
  on conflict (link_id, day, button) do update set count = public.fc_link_stats.count + 1;
$$;
revoke all on function public.fc_link_hit(uuid, int) from public, anon, authenticated;

-- After launch ───────────────────────────────────────────────────

-- #6 Carousel posts ("5 lessons from…"): slides drawn in the same plain card style.
alter table public.fc_posts drop constraint fc_posts_kind_check;
alter table public.fc_posts add constraint fc_posts_kind_check check (kind in ('card', 'gemini', 'carousel'));
alter table public.fc_posts
  add column slides      jsonb,   -- ["title", "1. lesson", ...]
  add column slide_urls  text[],
  add column slide_paths text[],
  add column pin         boolean not null default false; -- #14 starter kit: pin this post

-- #13 Best time to post, learned from the page's own results.
alter table public.fc_pages
  add column use_best_time boolean not null default false,
  add column best_time     text check (best_time ~ '^([01][0-9]|2[0-3]):00$'),
  add column starter_bio   text check (char_length(starter_bio) <= 300); -- #14 starter kit bio

-- Later ──────────────────────────────────────────────────────────

-- #7 Trend alert: topics rising across several reference accounts of a page.
create table public.fc_trends (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users(id) on delete cascade,
  page_id    uuid not null references public.fc_pages(id) on delete cascade,
  topic      text not null,
  accounts   int not null default 0,
  note       text,
  week_start date not null,
  used       boolean not null default false,
  created_at timestamptz not null default now()
);
create index fc_trends_page_idx on public.fc_trends(page_id, week_start desc);
alter table public.fc_trends enable row level security;
create policy fc_trends_select on public.fc_trends for select to authenticated using (user_id = (select auth.uid()));
revoke all on public.fc_trends from anon, authenticated;
grant select on public.fc_trends to authenticated;

-- #9 Proven templates from the whole community: line shapes only, no names, no handles, no quotes.
-- Filled weekly only once 50+ members have pages.
create table public.fc_templates (
  id         uuid primary key default gen_random_uuid(),
  pattern    text not null check (char_length(pattern) <= 200),   -- e.g. "X isn't Y. It's Z."
  why        text check (char_length(why) <= 200),
  strength   numeric not null default 0,
  week_start date not null,
  created_at timestamptz not null default now()
);
alter table public.fc_templates enable row level security;
create policy fc_templates_read on public.fc_templates for select to authenticated using (true);
revoke all on public.fc_templates from anon, authenticated;
grant select on public.fc_templates to authenticated;

-- Community templates refresh, Sundays 05:10 UTC.
select cron.schedule('fc_templates', '10 5 * * 0', $$select public.fc_call('fc_agent', '{"action":"templates"}')$$);

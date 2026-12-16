-- Forge Content — phase 1: pages, posts, storage buckets.
-- Lives in the ForgeOS Supabase project (vlemfxzahhvrkegdorpp). Everything is prefixed fc_
-- and nothing here reads or changes a ForgeOS table. Row-level security: each user sees only their own rows.

create or replace function public.fc_touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin new.updated_at = now(); return new; end $$;

-- One row per Instagram page the user runs.
create table public.fc_pages (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name        text not null check (char_length(name) between 1 and 60),
  handle      text not null default '' check (char_length(handle) <= 40),
  avatar_path text,                               -- in fc_avatars: <user_id>/...
  theme       text not null default '' check (char_length(theme) <= 1000),
  agent_notes text not null default '' check (char_length(agent_notes) <= 4000),
  name_font   jsonb,                              -- null = Inter | {"kind":"google","family":"Poppins"} | {"kind":"upload","path":"<user_id>/..."}
  quote_font  jsonb,
  card_bg     text not null default '#000000' check (card_bg ~ '^#[0-9a-fA-F]{6}$'),
  card_text   text not null default '#ffffff' check (card_text ~ '^#[0-9a-fA-F]{6}$'),
  quote_size  int  not null default 52 check (quote_size between 36 and 68),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index fc_pages_user_idx on public.fc_pages(user_id);
create trigger fc_pages_touch before update on public.fc_pages for each row execute function public.fc_touch_updated_at();

-- One row per post (phase 1: quote cards typed by hand).
create table public.fc_posts (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  page_id     uuid not null references public.fc_pages(id) on delete cascade,
  for_date    date not null default current_date,
  kind        text not null default 'card' check (kind in ('card')),
  quote       text not null check (char_length(quote) between 1 and 600),
  author      text check (author is null or char_length(author) between 1 and 80), -- null = original line; set = copied, credited on the card
  caption     text not null default '' check (char_length(caption) <= 2200),
  status      text not null default 'ready' check (status in ('ready', 'scheduled', 'posted', 'by_hand')),
  image_path  text,                               -- written only by fc_render
  image_url   text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index fc_posts_user_date_idx on public.fc_posts(user_id, for_date);
create index fc_posts_page_idx on public.fc_posts(page_id);
create trigger fc_posts_touch before update on public.fc_posts for each row execute function public.fc_touch_updated_at();

alter table public.fc_pages enable row level security;
alter table public.fc_posts enable row level security;

create policy fc_pages_own on public.fc_pages for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create policy fc_posts_select on public.fc_posts for select to authenticated using (user_id = (select auth.uid()));
create policy fc_posts_delete on public.fc_posts for delete to authenticated using (user_id = (select auth.uid()));
create policy fc_posts_insert on public.fc_posts for insert to authenticated with check (
  user_id = (select auth.uid())
  and exists (select 1 from public.fc_pages p where p.id = page_id and p.user_id = (select auth.uid()))
);
create policy fc_posts_update on public.fc_posts for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- The browser may not set the image columns or move a post to another page/user; fc_render (service role) does that.
revoke insert, update on public.fc_posts from anon, authenticated;
grant insert (page_id, for_date, kind, quote, author, caption) on public.fc_posts to authenticated;
grant update (for_date, quote, author, caption, status) on public.fc_posts to authenticated;
revoke all on public.fc_pages, public.fc_posts from anon;

-- Storage. fc_posts: rendered PNGs, public (Instagram's API needs a public URL), written only by fc_render.
-- fc_avatars: page pictures (public, shown on cards). fc_fonts: uploaded font files (private).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('fc_posts',   'fc_posts',   true,  10485760, array['image/png']),
  ('fc_avatars', 'fc_avatars', true,  5242880,  array['image/png', 'image/jpeg', 'image/webp']),
  ('fc_fonts',   'fc_fonts',   false, 5242880,  null)
on conflict (id) do nothing;

-- Users manage files only inside their own folder: <user_id>/...
create policy fc_storage_own_select on storage.objects for select to authenticated
  using (bucket_id in ('fc_avatars', 'fc_fonts') and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy fc_storage_own_insert on storage.objects for insert to authenticated
  with check (bucket_id in ('fc_avatars', 'fc_fonts') and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy fc_storage_own_update on storage.objects for update to authenticated
  using (bucket_id in ('fc_avatars', 'fc_fonts') and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy fc_storage_own_delete on storage.objects for delete to authenticated
  using (bucket_id in ('fc_avatars', 'fc_fonts') and (storage.foldername(name))[1] = (select auth.uid())::text);

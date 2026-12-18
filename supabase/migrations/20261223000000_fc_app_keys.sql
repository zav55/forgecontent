-- Forge Content — keys the server generates for itself (e.g. the Web Push key pair). Service role only.
create table if not exists public.fc_app_keys (
  key        text primary key,
  value      text not null,
  created_at timestamptz not null default now()
);
alter table public.fc_app_keys enable row level security;
revoke all on public.fc_app_keys from anon, authenticated;

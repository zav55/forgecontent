-- Forge Content — fixes found while applying to the live project.

-- Instagram needs JPEG: publishing and Gemini images store JPEG copies in fc_posts.
update storage.buckets set allowed_mime_types = array['image/png', 'image/jpeg'] where id = 'fc_posts';

-- Scheduled jobs do nothing until both Vault secrets exist (no hourly errors before setup is finished).
create or replace function public.fc_call(fn text, body jsonb default '{}'::jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare base text; secret text;
begin
  select decrypted_secret into base from vault.decrypted_secrets where name = 'fc_project_url';
  select decrypted_secret into secret from vault.decrypted_secrets where name = 'fc_cron_secret';
  if base is null or secret is null then return; end if;
  perform net.http_post(
    url := base || '/functions/v1/' || fn,
    headers := jsonb_build_object('content-type', 'application/json', 'x-fc-cron', secret),
    body := body,
    timeout_milliseconds := 5000);
end $$;
revoke all on function public.fc_call(text, jsonb) from public, anon, authenticated;

-- Service role only.
revoke all on public.fc_seen_comments from anon, authenticated;

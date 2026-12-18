-- Forge Content — internal secrets in Supabase Vault, so the functions work before anyone sets env secrets.
-- Env secrets (FC_CRON_SECRET, FC_ENCRYPTION_KEY) still win when set; they must then match these values
-- (cron) or be set before any user connects (encryption).

do $$ begin
  if not exists (select 1 from vault.secrets where name = 'fc_project_url') then
    perform vault.create_secret('https://vlemfxzahhvrkegdorpp.supabase.co', 'fc_project_url', 'Forge Content: project URL for cron calls');
  end if;
  if not exists (select 1 from vault.secrets where name = 'fc_cron_secret') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'fc_cron_secret', 'Forge Content: cron call secret');
  end if;
  if not exists (select 1 from vault.secrets where name = 'fc_encryption_key') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(48), 'base64'), 'fc_encryption_key', 'Forge Content: encrypts Gemini keys and Instagram tokens');
  end if;
end $$;

-- Read one of the Forge Content secrets. Service role only (edge functions).
create or replace function public.fc_secret(n text) returns text
language sql security definer set search_path = '' stable as $$
  select decrypted_secret from vault.decrypted_secrets where name = n and n in ('fc_cron_secret', 'fc_encryption_key');
$$;
revoke all on function public.fc_secret(text) from public, anon, authenticated;
grant execute on function public.fc_secret(text) to service_role;

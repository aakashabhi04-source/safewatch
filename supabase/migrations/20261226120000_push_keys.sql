-- SafeWatch: notification keys kept inside Supabase, so nobody has to copy secrets by hand.
-- * The webhook secret (shared by the alerts_push trigger and the push-alert function) is created
--   here, inside the database, and is never shown.
-- * The VAPID key pair is created once by the push-alert function and saved in the Vault.
-- * Only the public key can be read by the app.

do $$
begin
  if not exists (select 1 from vault.decrypted_secrets where name = 'push_webhook_secret') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'push_webhook_secret');
  end if;
end $$;

-- The function's settings (service role only). Edge Function secrets, when set, still win.
create or replace function public.push_config()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'webhook_secret', (select decrypted_secret from vault.decrypted_secrets where name = 'push_webhook_secret' limit 1),
    'vapid_public',   (select decrypted_secret from vault.decrypted_secrets where name = 'push_vapid_public' limit 1),
    'vapid_private',  (select decrypted_secret from vault.decrypted_secrets where name = 'push_vapid_private' limit 1));
$$;

-- Saves the VAPID pair once. Returns false when a pair already exists (another call won the race).
create or replace function public.push_store_vapid(p_public text, p_private text)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if p_public !~ '^[A-Za-z0-9_-]{80,100}$' or p_private !~ '^[A-Za-z0-9_-]{40,50}$' then
    raise exception 'bad input' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtext('safewatch_push_vapid'));
  if exists (select 1 from vault.decrypted_secrets where name = 'push_vapid_public') then return false; end if;
  perform vault.create_secret(p_private, 'push_vapid_private');
  perform vault.create_secret(p_public, 'push_vapid_public');
  return true;
end $$;

-- The public key, which every browser needs to subscribe. Not a secret.
create or replace function public.push_public_key()
returns text language sql stable security definer set search_path = '' as $$
  select coalesce((select decrypted_secret from vault.decrypted_secrets where name = 'push_vapid_public' limit 1), '');
$$;

revoke all on function public.push_config() from public, anon, authenticated;
revoke all on function public.push_store_vapid(text, text) from public, anon, authenticated;
grant execute on function public.push_config() to service_role;
grant execute on function public.push_store_vapid(text, text) to service_role;
revoke all on function public.push_public_key() from public;
grant execute on function public.push_public_key() to anon, authenticated, service_role;

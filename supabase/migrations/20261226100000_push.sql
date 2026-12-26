-- Instant notifications (Web Push) on the parent's phones. Safe to run more than once.
-- Setup (Vault secrets, Edge Function, VAPID keys): see README, "Instant iPhone notifications".

-- One row per browser/phone that turned notifications on. The endpoint is a secret URL from the
-- phone's push service; p256dh and auth are the keys the notification is encrypted with.
create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  endpoint text unique not null check (length(endpoint) <= 1000),
  p256dh text not null check (length(p256dh) <= 200),
  auth text not null check (length(auth) <= 100),
  created_at timestamptz default now(),
  user_agent text check (length(user_agent) <= 300)
);
create index if not exists push_subscriptions_user on public.push_subscriptions (user_id);

alter table public.push_subscriptions enable row level security;
drop policy if exists "read own push" on public.push_subscriptions;
create policy "read own push" on public.push_subscriptions for select using (auth.uid() = user_id);
drop policy if exists "add own push" on public.push_subscriptions;
create policy "add own push" on public.push_subscriptions for insert with check (auth.uid() = user_id);
drop policy if exists "delete own push" on public.push_subscriptions;
create policy "delete own push" on public.push_subscriptions for delete using (auth.uid() = user_id);
revoke all on public.push_subscriptions from anon;
revoke update on public.push_subscriptions from authenticated;

-- Saves this phone's subscription for the signed-in parent. The same phone signing in to another
-- account takes the row over (an endpoint belongs to one browser, so it can only notify one parent).
create or replace function public.save_push_subscription(
  p_endpoint text, p_p256dh text, p_auth text, p_user_agent text default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'not signed in' using errcode = '42501'; end if;
  if p_endpoint is null or p_endpoint !~ '^https://' or length(p_endpoint) > 1000
     or coalesce(p_p256dh, '') = '' or length(p_p256dh) > 200
     or coalesce(p_auth, '') = '' or length(p_auth) > 100 then
    raise exception 'bad input' using errcode = '22023';
  end if;
  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth, user_agent)
  values (auth.uid(), p_endpoint, p_p256dh, p_auth, left(p_user_agent, 300))
  on conflict (endpoint) do update
    set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth,
        user_agent = excluded.user_agent, created_at = now();
end $$;
revoke all on function public.save_push_subscription(text, text, text, text) from public, anon;
grant execute on function public.save_push_subscription(text, text, text, text) to authenticated;

-- pg_net sends HTTP requests from the database without waiting (Supabase ships it).
do $$ begin
  if exists (select 1 from pg_available_extensions where name = 'pg_net') then
    create extension if not exists pg_net;
  end if;
end $$;

-- After a real (non-demo) alert is saved, ask the push-alert Edge Function to notify the parent.
-- The function URL and the shared secret come from Supabase Vault, never from this file. Without
-- them this does nothing, and it never makes the insert fail.
create or replace function public.notify_push_alert()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_url text; v_secret text;
begin
  begin
    select decrypted_secret into v_url from vault.decrypted_secrets where name = 'push_function_url' limit 1;
    select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'push_webhook_secret' limit 1;
    if coalesce(v_url, '') = '' or coalesce(v_secret, '') = '' then return new; end if;
    perform net.http_post(
      url := v_url,
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-webhook-secret', v_secret),
      body := jsonb_build_object('alert_id', new.id, 'user_id', new.user_id),
      timeout_milliseconds := 15000);
  exception when others then
    raise warning 'push notification not sent: %', sqlerrm;
  end;
  return new;
end $$;
revoke all on function public.notify_push_alert() from public, anon, authenticated;

drop trigger if exists alerts_push on public.alerts;
create trigger alerts_push after insert on public.alerts
  for each row when (not new.is_demo) execute function public.notify_push_alert();

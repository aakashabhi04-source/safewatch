-- Linked child phones and alert upload from the SafeWatch child app.
--
-- Flow: the parent (signed in) calls create_pairing_code() and reads a 6-digit code.
-- The child app calls pair_device(code, name) with the public anon key and receives a
-- device token once. From then on it calls report_alert(token, ...) for flagged messages only.
-- The token is stored hashed; the child phone never holds the parent's password.

create extension if not exists pgcrypto with schema extensions;

alter table public.alerts add column if not exists app text;
alter table public.alerts add column if not exists sender text;
alter table public.alerts add column if not exists device_id uuid;
alter table public.alerts drop constraint if exists alerts_source_check;
alter table public.alerts add constraint alerts_source_check check (source in ('model','rule'));

alter table public.audit_log drop constraint if exists audit_log_action_check;
alter table public.audit_log add constraint audit_log_action_check check (action in (
  'sign in','alert created','review changed','alert deleted','retention purge','settings changed',
  'all data deleted','phone linked','phone removed','phone alert received'));

create table if not exists public.devices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  name text not null default 'Child phone',
  token_hash text unique,
  pairing_code text,
  pairing_expires_at timestamptz,
  created_at timestamptz not null default now(),
  paired_at timestamptz,
  last_seen_at timestamptz
);
create index if not exists devices_user on public.devices (user_id);
create unique index if not exists devices_pairing_code on public.devices (pairing_code) where pairing_code is not null;

alter table public.devices enable row level security;
drop policy if exists "own devices" on public.devices;
drop policy if exists "read own devices" on public.devices;
create policy "read own devices" on public.devices for select using (auth.uid() = user_id);
drop policy if exists "delete own devices" on public.devices;
create policy "delete own devices" on public.devices for delete using (auth.uid() = user_id);
-- Inserts and updates only happen through the functions below.

-- Parent: make a one-time code, valid for 10 minutes, for linking a new child phone.
create or replace function public.create_pairing_code(p_name text default 'Child phone')
returns text language plpgsql security definer set search_path = public, extensions as $$
declare v_code text;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  delete from public.devices where user_id = auth.uid() and token_hash is null;  -- drop unused codes
  loop
    -- cryptographically random 6-digit code (pgcrypto), not random()
    v_code := lpad(((('x' || encode(gen_random_bytes(4), 'hex'))::bit(32)::bigint) % 1000000)::text, 6, '0');
    exit when not exists (select 1 from public.devices where pairing_code = v_code);
  end loop;
  insert into public.devices (user_id, name, pairing_code, pairing_expires_at)
  values (auth.uid(), coalesce(nullif(trim(p_name), ''), 'Child phone'), v_code, now() + interval '10 minutes');
  return v_code;
end $$;

-- Failed pairing attempts, used to stop anyone guessing codes. Only the functions below touch it.
create table if not exists public.pairing_attempts (
  id bigint generated always as identity primary key,
  client text not null,
  created_at timestamptz not null default now()
);
create index if not exists pairing_attempts_time on public.pairing_attempts (created_at);
alter table public.pairing_attempts enable row level security;
revoke all on public.pairing_attempts from anon, authenticated;

-- Child app: exchange the code for a device token. Returns the token once.
-- A wrong code returns '' (so the failed attempt is recorded rather than rolled back).
-- Limits: 5 wrong codes per client and 30 overall per 10 minutes; codes are single-use and last 10 minutes.
create or replace function public.pair_device(p_code text, p_device_name text default null)
returns text language plpgsql security definer set search_path = public, extensions as $$
declare v_dev public.devices; v_token text; v_client text;
begin
  v_client := coalesce(
    nullif(split_part(coalesce(current_setting('request.headers', true)::json ->> 'x-forwarded-for', ''), ',', 1), ''),
    'unknown');
  delete from public.pairing_attempts where created_at < now() - interval '1 day';
  if (select count(*) from public.pairing_attempts
       where client = v_client and created_at > now() - interval '10 minutes') >= 5
     or (select count(*) from public.pairing_attempts
       where created_at > now() - interval '10 minutes') >= 30 then
    raise exception 'too many attempts, try again later' using errcode = 'P0001';
  end if;

  select * into v_dev from public.devices
   where pairing_code = trim(p_code) and pairing_expires_at > now() and token_hash is null
   for update;
  if not found then
    insert into public.pairing_attempts (client) values (v_client);
    return '';
  end if;

  v_token := encode(gen_random_bytes(32), 'hex');
  update public.devices set token_hash = encode(digest(v_token, 'sha256'), 'hex'),
         pairing_code = null, pairing_expires_at = null, paired_at = now(), last_seen_at = now(),
         -- keep the name the parent chose; use the phone's own name only if the parent left the default
         name = case when name = 'Child phone' then coalesce(nullif(left(trim(p_device_name), 40), ''), name) else name end
   where id = v_dev.id;
  insert into public.audit_log (user_id, action) values (v_dev.user_id, 'phone linked');
  return v_token;
end $$;

-- Child app: upload one flagged message (never called for safe messages).
create or replace function public.report_alert(
  p_token text, p_excerpt text, p_category text, p_score numeric, p_priority text,
  p_reasons text[], p_source text, p_app text, p_sender text, p_created_at timestamptz default now())
returns uuid language plpgsql security definer set search_path = public, extensions as $$
declare v_dev public.devices; v_id uuid;
begin
  select * into v_dev from public.devices where token_hash = encode(digest(p_token, 'sha256'), 'hex');
  if not found then raise exception 'unknown device' using errcode = 'P0002'; end if;
  insert into public.alerts (user_id, created_at, excerpt, category, score, priority, reasons, source, app, sender, device_id)
  values (v_dev.user_id, least(coalesce(p_created_at, now()), now()), left(p_excerpt, 280), p_category,
          greatest(0, least(1, p_score)), p_priority, coalesce(p_reasons[1:5], '{}'), p_source,
          left(p_app, 40), left(p_sender, 80), v_dev.id)
  returning id into v_id;
  update public.devices set last_seen_at = now() where id = v_dev.id;
  insert into public.audit_log (user_id, action, alert_id) values (v_dev.user_id, 'phone alert received', v_id);
  return v_id;
end $$;

-- Child app: check that its link still works (e.g. after the parent removed the phone).
create or replace function public.device_status(p_token text)
returns text language sql security definer set search_path = public, extensions as $$
  select coalesce((select name from public.devices where token_hash = encode(digest(p_token, 'sha256'), 'hex')), '');
$$;

revoke all on function public.create_pairing_code(text) from public, anon;
grant execute on function public.create_pairing_code(text) to authenticated;
grant execute on function public.pair_device(text, text) to anon, authenticated;
grant execute on function public.report_alert(text, text, text, numeric, text, text[], text, text, text, timestamptz) to anon, authenticated;
grant execute on function public.device_status(text) to anon, authenticated;

-- Live updates for the parent dashboard.
do $$ begin
  alter publication supabase_realtime add table public.alerts;
exception when duplicate_object then null; when undefined_object then null; end $$;

-- Child app: the parent's detection settings, so the phone uses the same threshold and retention.
-- Returns null for an unknown token; defaults when the parent has not changed them.
create or replace function public.device_settings(p_token text)
returns json language sql security definer set search_path = public, extensions as $$
  select json_build_object('threshold', coalesce(s.threshold, 0.74), 'retention_days', coalesce(s.retention_days, 30))
    from public.devices d left join public.settings s on s.user_id = d.user_id
   where d.token_hash = encode(digest(p_token, 'sha256'), 'hex');
$$;
revoke all on function public.device_settings(text) from public;
grant execute on function public.device_settings(text) to anon, authenticated;

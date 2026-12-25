-- Security hardening for linked phones and client writes. Safe to run more than once.

-- Pairing codes: 8 characters from 32 unambiguous symbols (no I, O, 0, 1): about 10^12 codes,
-- so guessing one in its 10 minutes is impractical without a global limit anyone could trip.
create or replace function public.create_pairing_code(p_name text default 'Child phone')
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_code text; v_bytes bytea; v_name text;
begin
  if auth.uid() is null then raise exception 'not signed in' using errcode = '42501'; end if;
  v_name := coalesce(nullif(left(trim(p_name), 40), ''), 'Child phone');
  delete from public.devices where token_hash is null and pairing_expires_at < now();
  -- one open code per parent
  delete from public.devices where user_id = auth.uid() and token_hash is null;
  loop
    v_bytes := extensions.gen_random_bytes(8);
    v_code := '';
    for i in 0..7 loop
      v_code := v_code || substr(v_alphabet, (get_byte(v_bytes, i) % 32) + 1, 1);
    end loop;
    begin
      insert into public.devices (user_id, name, pairing_code, pairing_expires_at)
      values (auth.uid(), v_name, v_code, now() + interval '10 minutes');
      exit;
    exception when unique_violation then
      -- extremely unlikely: try another code
    end;
  end loop;
  return v_code;
end $$;

-- Child app: exchange the code for a device token. A wrong code returns '' and is recorded.
-- Limit: 10 wrong codes per client per 10 minutes (client = the address added by the proxy).
create or replace function public.pair_device(p_code text, p_device_name text default null)
returns text language plpgsql security definer set search_path = '' as $$
declare v_dev public.devices; v_token text; v_client text; v_headers json; v_xff text; v_code text;
begin
  v_headers := coalesce(nullif(current_setting('request.headers', true), ''), '{}')::json;
  v_xff := coalesce(v_headers ->> 'x-forwarded-for', '');
  -- proxies append the real address, so trust the last entry, not the first (which the caller writes)
  v_client := coalesce(nullif(v_headers ->> 'cf-connecting-ip', ''),
                       nullif(trim(regexp_replace(v_xff, '^.*,', '')), ''), 'unknown');
  delete from public.pairing_attempts where created_at < now() - interval '1 day';
  if (select count(*) from public.pairing_attempts
       where client = v_client and created_at > now() - interval '10 minutes') >= 10 then
    raise exception 'too many attempts, try again later' using errcode = 'P0001';
  end if;

  v_code := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
  select * into v_dev from public.devices
   where pairing_code = v_code and pairing_expires_at > now() and token_hash is null
   for update;
  if not found then
    insert into public.pairing_attempts (client) values (left(v_client, 100));
    return '';
  end if;

  v_token := encode(extensions.gen_random_bytes(32), 'hex');
  update public.devices set token_hash = encode(extensions.digest(v_token, 'sha256'), 'hex'),
         pairing_code = null, pairing_expires_at = null, paired_at = now(), last_seen_at = now(),
         -- keep the name the parent chose; use the phone's own name only if the parent left the default
         name = case when name = 'Child phone' then coalesce(nullif(left(trim(p_device_name), 40), ''), name) else name end
   where id = v_dev.id;
  insert into public.audit_log (user_id, action) values (v_dev.user_id, 'phone linked');
  return v_token;
end $$;

-- Child app: upload one flagged message. Inputs are validated and limited to 200 alerts an hour per phone.
create or replace function public.report_alert(
  p_token text, p_excerpt text, p_category text, p_score numeric, p_priority text,
  p_reasons text[], p_source text, p_app text, p_sender text, p_created_at timestamptz default now())
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_dev public.devices; v_id uuid;
begin
  select * into v_dev from public.devices where token_hash = encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex');
  if not found then raise exception 'unknown device' using errcode = 'P0002'; end if;
  if p_category is null or length(p_category) > 40
     or p_score is null or p_score = 'NaN'::numeric or p_score < 0 or p_score > 1
     or p_priority not in ('High', 'Medium', 'Low')
     or coalesce(p_source, 'model') not in ('model', 'rule')
     or coalesce(array_length(p_reasons, 1), 0) > 20
     or exists (select 1 from unnest(coalesce(p_reasons, '{}')) r where length(r) > 200) then
    raise exception 'bad input' using errcode = '22023';
  end if;
  if (select count(*) from public.alerts
       where device_id = v_dev.id and created_at > now() - interval '1 hour') >= 200 then
    raise exception 'rate limited' using errcode = 'P0001';
  end if;
  insert into public.alerts (user_id, created_at, excerpt, category, score, priority, reasons, source, app, sender, device_id)
  values (v_dev.user_id,
          -- not in the future, and not so old that tonight's purge would delete it unseen
          greatest(least(coalesce(p_created_at, now()), now()), now() - interval '2 days'),
          left(coalesce(p_excerpt, ''), 280), p_category, p_score, p_priority,
          coalesce(p_reasons[1:5], '{}'), coalesce(p_source, 'model'),
          left(p_app, 40), left(p_sender, 80), v_dev.id)
  returning id into v_id;
  update public.devices set last_seen_at = now() where id = v_dev.id;
  insert into public.audit_log (user_id, action, alert_id) values (v_dev.user_id, 'phone alert received', v_id);
  return v_id;
end $$;

create or replace function public.device_status(p_token text)
returns text language sql security definer set search_path = '' as $$
  select coalesce((select name from public.devices
                   where token_hash = encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex')), '');
$$;

create or replace function public.device_settings(p_token text)
returns json language sql security definer set search_path = '' as $$
  select json_build_object('threshold', coalesce(s.threshold, 0.74), 'retention_days', coalesce(s.retention_days, 30))
    from public.devices d left join public.settings s on s.user_id = d.user_id
   where d.token_hash = encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex');
$$;

-- Functions: nothing for PUBLIC; only the roles that need each one.
revoke all on function public.create_pairing_code(text) from public, anon;
revoke all on function public.pair_device(text, text) from public;
revoke all on function public.report_alert(text, text, text, numeric, text, text[], text, text, text, timestamptz) from public;
revoke all on function public.device_status(text) from public;
revoke all on function public.device_settings(text) from public;
revoke all on function public.increment_safe_count(date) from public, anon;
grant execute on function public.create_pairing_code(text) to authenticated;
grant execute on function public.pair_device(text, text) to anon, authenticated;
grant execute on function public.report_alert(text, text, text, numeric, text, text[], text, text, text, timestamptz) to anon, authenticated;
grant execute on function public.device_status(text) to anon, authenticated;
grant execute on function public.device_settings(text) to anon, authenticated;
grant execute on function public.increment_safe_count(date) to authenticated;

-- Parents may only change the review status of an alert, not its time, source or phone.
revoke update on public.alerts from anon, authenticated;
grant update (review_status) on public.alerts to authenticated;
alter table public.alerts drop constraint if exists alerts_created_not_future;
alter table public.alerts add constraint alerts_created_not_future check (created_at <= now() + interval '5 minutes') not valid;
alter table public.alerts drop constraint if exists alerts_category_length;
alter table public.alerts add constraint alerts_category_length check (length(category) <= 40) not valid;
alter table public.devices drop constraint if exists devices_name_length;
alter table public.devices add constraint devices_name_length check (length(name) <= 40) not valid;

-- Audit entries written by the app are limited to its own actions and the current time;
-- phone entries ('phone linked', 'phone alert received') can only come from the functions above.
drop policy if exists "add own audit" on public.audit_log;
create policy "add own audit" on public.audit_log for insert with check (
  auth.uid() = user_id
  and action in ('sign in','alert created','review changed','alert deleted','retention purge',
                 'settings changed','all data deleted','phone removed')
  and created_at > now() - interval '1 minute' and created_at < now() + interval '1 minute');
revoke update on public.audit_log from anon, authenticated;
revoke all on public.devices from anon;
revoke insert, update on public.devices from authenticated;

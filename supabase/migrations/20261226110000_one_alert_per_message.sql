-- SafeWatch: one alert for one message.
-- report_alert returns the existing alert when the same phone reports the same message from the
-- same sender again within 15 minutes, instead of adding a duplicate.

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
  -- The same message from the same sender, reported again within 15 minutes (a chat app
  -- reposting its notification, or the child phone retrying), is one alert, not two.
  select id into v_id from public.alerts
   where device_id = v_dev.id
     and excerpt = left(coalesce(p_excerpt, ''), 280)
     and coalesce(sender, '') = coalesce(left(p_sender, 80), '')
     and coalesce(app, '') = coalesce(left(p_app, 40), '')
     and created_at > greatest(least(coalesce(p_created_at, now()), now()), now() - interval '2 days') - interval '15 minutes'
   order by created_at desc limit 1;
  if v_id is not null then
    update public.devices set last_seen_at = now() where id = v_dev.id;
    return v_id;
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

create index if not exists alerts_device_recent on public.alerts (device_id, created_at desc);

revoke all on function public.report_alert(text, text, text, numeric, text, text[], text, text, text, timestamptz) from public;
grant execute on function public.report_alert(text, text, text, numeric, text, text[], text, text, text, timestamptz) to anon, authenticated;

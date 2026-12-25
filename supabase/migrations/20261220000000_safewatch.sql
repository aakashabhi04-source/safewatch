-- SafeWatch schema. Every table has Row Level Security: a parent sees only their own rows.

create table if not exists public.settings (
  user_id uuid primary key references auth.users on delete cascade,
  retention_days int not null default 30 check (retention_days between 1 and 365),
  threshold numeric(3,2) not null default 0.74 check (threshold between 0.5 and 0.99)
);

create table if not exists public.alerts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  created_at timestamptz not null default now(),
  excerpt varchar(280) not null,
  category text not null,
  score numeric(5,4) not null,
  priority text not null check (priority in ('High','Medium','Low')),
  reasons text[] not null default '{}',
  source text not null check (source in ('model','rule')),
  review_status text not null default 'pending' check (review_status in ('pending','confirmed','uncertain','dismissed')),
  is_demo boolean not null default false
);
create index if not exists alerts_user_created on public.alerts (user_id, created_at desc);

create table if not exists public.daily_safe_counts (
  user_id uuid not null references auth.users on delete cascade,
  date date not null,
  count int not null default 0,
  primary key (user_id, date)
);

-- Actions only. There is deliberately no column for message text.
create table if not exists public.audit_log (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  created_at timestamptz not null default now(),
  action text not null check (action in ('sign in','alert created','review changed','alert deleted',
                                         'retention purge','settings changed','all data deleted')),
  alert_id uuid null
);

alter table public.settings enable row level security;
alter table public.alerts enable row level security;
alter table public.daily_safe_counts enable row level security;
alter table public.audit_log enable row level security;

drop policy if exists "own settings" on public.settings;
create policy "own settings" on public.settings for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "own alerts" on public.alerts;
create policy "own alerts" on public.alerts for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "own safe counts" on public.daily_safe_counts;
create policy "own safe counts" on public.daily_safe_counts for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "read own audit" on public.audit_log;
create policy "read own audit" on public.audit_log for select using (auth.uid() = user_id);
drop policy if exists "add own audit" on public.audit_log;
create policy "add own audit" on public.audit_log for insert with check (auth.uid() = user_id);
drop policy if exists "delete own audit" on public.audit_log;
create policy "delete own audit" on public.audit_log for delete using (auth.uid() = user_id);

-- Atomic "+1 safe check today" for the signed-in parent.
create or replace function public.increment_safe_count(p_date date)
returns void language sql security invoker as $$
  insert into public.daily_safe_counts (user_id, date, count) values (auth.uid(), p_date, 1)
  on conflict (user_id, date) do update set count = public.daily_safe_counts.count + 1;
$$;

-- Retention purge for all parents: delete alerts older than each parent's retention_days
-- and write one "retention purge" audit entry per parent affected.
create or replace function public.purge_expired_alerts()
returns int language plpgsql security definer set search_path = public as $$
declare total int := 0; r record;
begin
  for r in
    with deleted as (
      delete from public.alerts a
      using (select u.id as uid, coalesce(s.retention_days, 30) as days
             from auth.users u left join public.settings s on s.user_id = u.id) d
      where a.user_id = d.uid and a.created_at < now() - make_interval(days => d.days)
      returning a.user_id
    ) select user_id, count(*) n from deleted group by user_id
  loop
    insert into public.audit_log (user_id, action) values (r.user_id, 'retention purge');
    total := total + r.n;
  end loop;
  return total;
end $$;
revoke all on function public.purge_expired_alerts() from public, anon, authenticated;

-- Run it every night at 02:00 UTC (needs the pg_cron extension, enabled in Supabase > Database > Extensions).
create extension if not exists pg_cron;
select cron.schedule('safewatch-retention-purge', '0 2 * * *', $$select public.purge_expired_alerts();$$);

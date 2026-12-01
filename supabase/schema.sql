-- 90-Day Workout Log: database schema for Supabase
-- Each person's logs are private (row level security). The leaderboard only
-- exposes names, points and totals through a security-definer function.

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 30),
  unit text not null default 'kg' check (unit in ('kg','lb')),
  share_weight boolean not null default false,
  start_date date not null default current_date,
  protein_target int check (protein_target is null or (protein_target between 40 and 300)),
  created_at timestamptz not null default now()
);

create table if not exists public.day_logs (
  user_id uuid not null references auth.users(id) on delete cascade,
  day int not null check (day between 1 and 90),
  data jsonb not null default '{}'::jsonb,
  done boolean not null default false,
  points int not null default 0,
  updated_at timestamptz not null default now(),
  primary key (user_id, day)
);

create table if not exists public.checkins (
  user_id uuid not null references auth.users(id) on delete cascade,
  week int not null check (week between 1 and 13),
  weight numeric check (weight is null or (weight > 0 and weight < 1000)),
  waist numeric check (waist is null or (waist > 0 and waist < 500)),
  updated_at timestamptz not null default now(),
  primary key (user_id, week)
);

alter table public.profiles enable row level security;
alter table public.day_logs enable row level security;
alter table public.checkins enable row level security;

drop policy if exists "own profile" on public.profiles;
create policy "own profile" on public.profiles for all
  using ((select auth.uid()) = id) with check ((select auth.uid()) = id);

drop policy if exists "own logs" on public.day_logs;
create policy "own logs" on public.day_logs for all
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

drop policy if exists "own checkins" on public.checkins;
create policy "own checkins" on public.checkins for all
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

-- Points are computed by the database, not the browser, so nobody can just
-- type in a big number. Per day:
--   10 for marking a training day done (rest days, day % 7 = 0, score nothing)
--    1 per set with reps or seconds filled in (max 16)
--    3 for cardio minutes logged
--    2 per daily habit ticked (max 4 habits)
create or replace function public.score_day() returns trigger
language plpgsql set search_path = public as $$
declare
  sets_logged int := 0;
  habits int := 0;
  ex record;
  s jsonb;
begin
  new.updated_at := now();
  if new.day % 7 = 0 then
    new.points := 0;
    return new;
  end if;
  if jsonb_typeof(new.data->'sets') = 'object' then
    for ex in select value from jsonb_each(new.data->'sets') loop
      if jsonb_typeof(ex.value) = 'array' then
        for s in select value from jsonb_array_elements(ex.value) loop
          if jsonb_typeof(s) = 'object' and coalesce(s->>'r','') ~ '^[0-9]+(\.[0-9]+)?$' and (s->>'r')::numeric > 0 then
            sets_logged := sets_logged + 1;
          end if;
        end loop;
      end if;
    end loop;
  end if;
  if jsonb_typeof(new.data->'hab') = 'object' then
    select count(*) into habits from jsonb_each(new.data->'hab')
      where key in ('protein','nosugar','steps','sleep') and value = 'true'::jsonb;
  end if;
  new.points := (case when new.done then 10 else 0 end)
    + least(sets_logged, 16)
    + (case when coalesce(new.data->'cardio'->>'min','') ~ '^[0-9]{1,4}$' and (new.data->'cardio'->>'min')::int > 0 then 3 else 0 end)
    + 2 * least(habits, 4);
  return new;
end $$;

drop trigger if exists score_day on public.day_logs;
create trigger score_day before insert or update on public.day_logs
  for each row execute function public.score_day();

-- Leaderboard. Returns only names and totals; never raw logs.
-- Bonus: +15 for every full week (all 6 training days done).
-- weight_pct only for people who switched on share_weight.
create or replace function public.leaderboard()
returns table (
  user_id uuid, display_name text, total_points int, week_points int, sessions int,
  full_weeks int, done_days int[], start_date date, weight_pct numeric
)
language sql stable security definer set search_path = public as $$
  with d as (
    select l.user_id, l.day, l.done, l.points, p.start_date + (l.day - 1) as on_date
    from day_logs l join profiles p on p.id = l.user_id
  ),
  weeks as (
    select user_id, count(*) filter (where n = 6) as full_weeks from (
      select user_id, ((day - 1) / 7) as wk, count(*) filter (where done and day % 7 <> 0) as n
      from d group by user_id, ((day - 1) / 7)
    ) x group by user_id
  ),
  agg as (
    select user_id,
      sum(points) as pts,
      sum(points) filter (where on_date >= date_trunc('week', current_date)::date and on_date <= current_date) as wpts,
      count(*) filter (where done and day % 7 <> 0) as sessions,
      array_agg(day order by day) filter (where done) as done_days
    from d group by user_id
  ),
  wt as (
    select c.user_id,
      (array_agg(c.weight order by c.week asc))[1] as first_w,
      (array_agg(c.weight order by c.week desc))[1] as last_w,
      count(*) as n
    from checkins c where c.weight is not null group by c.user_id
  )
  select p.id, p.display_name,
    (coalesce(a.pts, 0) + 15 * coalesce(w.full_weeks, 0))::int,
    coalesce(a.wpts, 0)::int,
    coalesce(a.sessions, 0)::int,
    coalesce(w.full_weeks, 0)::int,
    coalesce(a.done_days, '{}'),
    p.start_date,
    case when p.share_weight and wt.n >= 2 and wt.first_w > 0
      then round((wt.first_w - wt.last_w) / wt.first_w * 100, 1) end
  from profiles p
  left join agg a on a.user_id = p.id
  left join weeks w on w.user_id = p.id
  left join wt on wt.user_id = p.id
  order by 3 desc, 5 desc, p.display_name;
$$;

revoke all on function public.leaderboard() from public, anon;
grant execute on function public.leaderboard() to authenticated;
revoke all on function public.score_day() from public, anon, authenticated;

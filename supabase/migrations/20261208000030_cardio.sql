-- Cardio goal tracking: a goal in minutes per round (usually a week), what was done, and a reset that
-- closes the round (kept as history) and starts a new one with the same goal.
create table public.cardio_rounds (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  goal_min   integer not null check (goal_min between 1 and 10000),
  started_at timestamptz not null default now(),
  ended_at   timestamptz
);
create unique index cardio_rounds_one_open on public.cardio_rounds (user_id) where ended_at is null;
create index cardio_rounds_user on public.cardio_rounds (user_id, started_at desc);

create table public.cardio_logs (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  round_id   uuid not null references public.cardio_rounds(id) on delete cascade,
  done_on    date not null default current_date,
  activity   text not null check (length(activity) between 1 and 60),
  minutes    integer not null check (minutes between 1 and 1000),
  created_at timestamptz not null default now()
);
create index cardio_logs_round on public.cardio_logs (round_id, done_on desc);

alter table public.cardio_rounds enable row level security;
alter table public.cardio_logs enable row level security;
create policy own_rounds on public.cardio_rounds for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy own_logs on public.cardio_logs for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy super_admin_all on public.cardio_rounds for all to authenticated using (private.is_super_admin()) with check (private.is_super_admin());
create policy super_admin_all on public.cardio_logs for all to authenticated using (private.is_super_admin()) with check (private.is_super_admin());
grant select, insert, update, delete on public.cardio_rounds, public.cardio_logs to authenticated;

-- Reset: close the open round and start a new one with the same goal, in one step
create or replace function public.cardio_reset() returns uuid
language plpgsql security invoker set search_path = '' as $$
declare g integer; nid uuid;
begin
  update public.cardio_rounds set ended_at = now() where user_id = auth.uid() and ended_at is null returning goal_min into g;
  if g is null then raise exception 'no open round'; end if;
  insert into public.cardio_rounds (user_id, goal_min) values (auth.uid(), g) returning id into nid;
  return nid;
end $$;
grant execute on function public.cardio_reset() to authenticated;

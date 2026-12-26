create table public.trader_preferences (
  user_id bigint primary key references public.users(id) on delete cascade,
  seen bigint not null default 0,
  watched integer[] not null default '{}' check (cardinality(watched)<=200)
);
alter table public.trader_preferences enable row level security;
revoke all on public.trader_preferences from public,anon,authenticated,service_role;
grant select on public.trader_preferences to service_role;

create function public.bm_preferences(uid bigint, mark_seen bigint, market integer, watching boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare prefs public.trader_preferences;
begin
  if mark_seen is not null or market is not null then
    insert into public.trader_preferences(user_id) values(uid) on conflict do nothing;
    select * into prefs from public.trader_preferences where user_id=uid for update;
    if mark_seen is not null then
      prefs.seen:=greatest(prefs.seen,least(mark_seen,floor(extract(epoch from now())*1000)::bigint));
    elsif watching then
      if not exists(select 1 from public.markets where onchain_market_id='bm-play-v1:'||market)
        then raise exception 'Invalid market'; end if;
      if not market=any(prefs.watched) then prefs.watched:=array_append(prefs.watched,market); end if;
    else
      prefs.watched:=array_remove(prefs.watched,market);
    end if;
    update public.trader_preferences set seen=prefs.seen, watched=prefs.watched where user_id=uid;
  else
    select * into prefs from public.trader_preferences where user_id=uid;
  end if;
  return jsonb_build_object('seen',coalesce(prefs.seen,0),'watched',coalesce(prefs.watched,'{}'),
    'scores',coalesce((select jsonb_agg(x order by x.time) from (
      select round(extract(epoch from as_of)*1000)::bigint as time,score
      from public.reputation_snapshots where user_id=uid and method_version='bm-play-v1' and score is not null
      order by as_of desc limit 101) x),'[]'::jsonb));
end $$;
revoke all on function public.bm_preferences(bigint,bigint,integer,boolean) from public,anon,authenticated;
grant execute on function public.bm_preferences(bigint,bigint,integer,boolean) to service_role;

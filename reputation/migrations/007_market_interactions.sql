create table public.market_comments (
 id bigint generated always as identity primary key,
 market integer not null check(market>0),
 user_id bigint not null references public.users(id) on delete cascade,
 message text not null check(char_length(btrim(message)) between 1 and 400),
 posted timestamptz not null default now()
);
create index market_comments_recent on public.market_comments(market,id desc);
create table public.price_alerts (
 user_id bigint not null references public.users(id) on delete cascade,
 market integer not null check(market>0),
 above boolean not null,
 target smallint not null check(target between 1 and 99),
 after_event bigint not null,
 primary key(user_id,market)
);
alter table public.market_comments enable row level security;
alter table public.price_alerts enable row level security;
revoke all on public.market_comments,public.price_alerts from public,anon,authenticated,service_role;
grant select on public.market_comments,public.price_alerts to service_role;

create function public.bm_interact(uid bigint, contract integer, action text, content text, threshold integer, direction boolean)
returns boolean language plpgsql security definer set search_path='' as $$
declare mid bigint; active boolean;
begin
  select id,status='open' into mid,active from public.markets where onchain_market_id='bm-play-v1:'||contract;
  if mid is null then return false; end if;
  if action='comment' then
    insert into public.market_comments(user_id,market,message) values(uid,contract,content);
  elsif action='clear' then
    delete from public.price_alerts where user_id=uid and market=contract;
  elsif action='alert' and active then
    perform 1 from public.markets where id=mid and status='open' for update;
    if not found then return false; end if;
    if not exists(select 1 from public.bm_commands where body->>'op'='create' and body->>'m'=contract::text
      and (body->>'closesAt')::bigint>extract(epoch from now())*1000) then return false; end if;
    insert into public.price_alerts(user_id,market,above,target,after_event)
    values(uid,contract,direction,threshold,(select coalesce(max(bm_event),0) from public.trades where market_id=mid))
    on conflict(user_id,market) do update set above=excluded.above,target=excluded.target,after_event=excluded.after_event;
  else return false;
  end if;
  return true;
end $$;
revoke all on function public.bm_interact(bigint,integer,text,text,integer,boolean) from public,anon,authenticated;
grant execute on function public.bm_interact(bigint,integer,text,text,integer,boolean) to service_role;

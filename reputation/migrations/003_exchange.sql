-- Run once after 001 and 002. Keep earlier simulations outside the shared book.
begin;
create table public.bm_commands (
  seq bigint primary key,
  actor_id bigint not null references public.users(id),
  request_id uuid not null,
  body jsonb not null,
  unique(actor_id,request_id)
);
alter table public.bm_commands enable row level security;
revoke all on public.bm_commands from public,anon,authenticated;
grant select on public.bm_commands to service_role;
alter table public.trades add column bm_event bigint;
create unique index bm_fill_once on public.trades(market_id,bm_event,role) where bm_event is not null;

create function public.bm_commit(expected bigint, actor bigint, request_id uuid,
    cmd jsonb, executions jsonb, snapshots jsonb)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  market_key text := 'bm-play-v1:' || (cmd->>'m');
  mid bigint;
  stamp timestamptz := to_timestamp((cmd->>'time')::double precision / 1000);
  entry jsonb;
begin
  lock table public.bm_commands in share row exclusive mode;
  if expected is distinct from (select coalesce(max(seq),0) from public.bm_commands)
     or (cmd->>'u')::bigint is distinct from actor+2 then return false; end if;
  insert into public.bm_commands values(expected+1,actor,request_id,cmd)
    on conflict do nothing;
  if not found then return false; end if;
  if cmd->>'op'='create' then
    insert into public.markets(onchain_market_id,question) values(market_key,cmd->>'title');
  else
    select id into strict mid from public.markets where onchain_market_id=market_key and status='open' for update;
    if cmd->>'op'='resolve' then
      update public.markets set status='resolved',resolved_at=stamp,
        outcome=case when (cmd->>'yes')::boolean then 'YES' else 'NO' end where id=mid;
    end if;
  end if;
  for entry in select value from jsonb_array_elements(executions) loop
    insert into public.trades(user_id,market_id,action,role,side,shares,price,created_at,bm_event)
    values((entry->>'u')::bigint-2,mid,
      case when (entry->>'buy')::boolean then 'buy' else 'sell' end,
      case when entry->>'order'=entry->>'maker' then 'maker' else 'taker' end,
      case when (entry->>'yes')::boolean then 'YES' else 'NO' end,
      (entry->>'q')::numeric,(entry->>'price')::numeric/100,stamp,(entry->>'n')::bigint);
  end loop;
  for entry in select value from jsonb_array_elements(snapshots) loop
    insert into public.reputation_snapshots(user_id,as_of,method_version,n_positions,score,
      win_rate,realized_edge,performance_score,consistency_score,confidence_score)
    values((entry->>'uid')::bigint,stamp,'bm-play-v1',(entry->>'n_closed_lots')::int,
      (entry->>'score')::numeric,(entry->>'win_rate')::numeric,(entry->>'avg_edge_ticks')::numeric,
      (entry->>'performance_score')::numeric,(entry->>'consistency_score')::numeric,(entry->>'confidence_score')::numeric);
  end loop;
  return true;
end $$;
revoke all on function public.bm_commit(bigint,bigint,uuid,jsonb,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.bm_commit(bigint,bigint,uuid,jsonb,jsonb,jsonb) to service_role;
commit;

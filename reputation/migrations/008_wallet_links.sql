create table public.bm_wallet_links (
  secondary_id bigint primary key references public.users(id),
  primary_id bigint unique not null references public.users(id),
  linked_at timestamptz not null default now(),
  check (secondary_id <> primary_id)
);
alter table public.bm_wallet_links enable row level security;
revoke all on public.bm_wallet_links from public,anon,authenticated,service_role;
grant select on public.bm_wallet_links to service_role;

-- Keep the signed address for audit, but issue sessions for the retained portfolio.
create function public.bm_map_wallet() returns trigger language plpgsql
set search_path = '' as $$
begin
  if tg_table_name = 'wallet_auth_sessions' then
    select coalesce(l.primary_id,u.id) into strict new.user_id
    from public.users u left join public.bm_wallet_links l on l.secondary_id=u.id
    where u.wallet_address=new.wallet_address;
  elsif exists(select from public.bm_wallet_links where secondary_id=new.actor_id) then
    raise exception 'Inactive portfolio';
  end if;
  return new;
end $$;
revoke execute on function public.bm_map_wallet() from public,anon,authenticated;
create trigger bm_map_login before insert on public.wallet_auth_sessions
for each row execute function public.bm_map_wallet();
create trigger bm_check_portfolio before insert on public.bm_commands
for each row execute function public.bm_map_wallet();

create function public.bm_link_wallet(keep_address text, extra_address text, session_hash text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  keeper bigint;
  extra bigint;
begin
  if keep_address !~ '^0x[0-9a-f]{40}$' or extra_address !~ '^0x[0-9a-f]{40}$'
     or keep_address=extra_address or extra_address is null then return 'invalid'; end if;
  -- Serialize rare links against logins, fills and journal submissions.
  lock table public.bm_wallet_links, public.wallet_auth_sessions, public.bm_commands, public.trades in share row exclusive mode;
  select u.id into keeper from public.users u join public.wallet_auth_sessions s on u.id=s.user_id
    where u.wallet_address=keep_address and s.wallet_address=keep_address and s.id_hash=session_hash
      and s.revoked_at is null and s.expires_at>clock_timestamp();
  if keeper is null then return 'expired'; end if;
  insert into public.users(wallet_address) values(extra_address) on conflict(wallet_address) do nothing;
  select id into strict extra from public.users where wallet_address=extra_address;
  if exists(select from public.bm_wallet_links where primary_id in (keeper,extra) or secondary_id in (keeper,extra)) then return 'linked'; end if;
  if exists(select from public.bm_commands where actor_id=extra)
    or exists(select from public.trades where user_id=extra)
    or exists(select from public.reputation_snapshots where user_id=extra)
    then return 'used'; end if;
  insert into public.bm_wallet_links(secondary_id,primary_id) values(extra,keeper);
  update public.wallet_auth_sessions set revoked_at=clock_timestamp()
    where user_id in (extra,keeper) and id_hash<>session_hash and revoked_at is null;
  return 'ok';
end $$;
revoke all on function public.bm_link_wallet(text,text,text) from public,anon,authenticated;
grant execute on function public.bm_link_wallet(text,text,text) to service_role;

create table public.bm_admins(
 user_id bigint primary key references public.users(id),
 granted_at timestamptz not null default now()
);
create table public.bm_restrictions(
 user_id bigint primary key references public.users(id),
 reason text not null, since timestamptz not null default now()
);
create table public.bm_controls(
 singleton boolean primary key default true check(singleton),
 paused boolean not null default false,
 revision bigint not null default 0
);
insert into public.bm_controls default values;
create table public.bm_admin_log(
 revision bigint primary key,
 actor bigint not null references public.users(id),
 decision text not null, target bigint, reason text not null,
 recorded timestamptz not null default now()
);
alter table public.bm_admins enable row level security;
alter table public.bm_restrictions enable row level security;
alter table public.bm_controls enable row level security;
alter table public.bm_admin_log enable row level security;
revoke all on public.bm_admins,public.bm_restrictions,public.bm_controls,public.bm_admin_log from public,anon,authenticated,service_role;
grant select on public.bm_admins,public.bm_restrictions,public.bm_controls,public.bm_admin_log to service_role;

-- Serialize decisions by revision. No role-management commands are exposed.
create function public.bm_admin_decide(session_hash text, admin_id bigint, expected bigint, choice text, subject bigint, note text)
returns text language plpgsql security definer set search_path='' as $$
declare current_state public.bm_controls%rowtype;
begin
 select * into strict current_state from public.bm_controls where singleton for update;
 perform 1 from public.bm_admins a join public.wallet_auth_sessions s on s.user_id=a.user_id
 where a.user_id=admin_id and s.id_hash=session_hash and s.revoked_at is null and s.expires_at>clock_timestamp() for share;
 if not found then return 'forbidden'; end if;
 if expected is distinct from current_state.revision then return 'stale'; end if;
 if note is null or char_length(btrim(note)) not between 3 and 200 then return 'invalid'; end if;
 if choice in ('pause','resume') then
   if subject is not null or current_state.paused=(choice='pause') then return 'invalid'; end if;
   update public.bm_controls set paused=(choice='pause') where singleton;
 elsif choice in ('suspend','reinstate') then
   if subject is null or exists(select from public.bm_admins where user_id=subject)
     or not exists(select from public.users where id=subject and wallet_address ~ '^0x[0-9a-f]{40}$')
     or exists(select from public.bm_wallet_links where secondary_id=subject) then return 'invalid'; end if;
   if choice='suspend' then
     insert into public.bm_restrictions(user_id,reason) values(subject,btrim(note)) on conflict do nothing;
   else delete from public.bm_restrictions where user_id=subject;
   end if;
   if not found then return 'invalid'; end if;
 elsif choice in ('hide','restore','dismiss') then
   if not public.bm_review(subject,choice) then return 'invalid'; end if;
 else return 'invalid'; end if;
 update public.bm_controls set revision=revision+1 where singleton;
 insert into public.bm_admin_log(revision,actor,decision,target,reason)
 values(expected+1,admin_id,choice,subject,btrim(note));
 return 'ok';
end $$;

create function public.bm_guard_activity() returns trigger language plpgsql security definer set search_path='' as $$
declare uid bigint; stopped boolean;
begin
 if tg_table_name='bm_commands' then
   if new.body->>'op' not in ('create','order') then return new; end if;
   uid:=new.actor_id;
 elsif tg_table_name='bm_wallet_links' then
   uid:=new.primary_id;
 else uid:=new.user_id;
 end if;
 select paused into strict stopped from public.bm_controls where singleton for share;
 if tg_table_name='bm_commands' then
   if stopped and new.body->>'op'='order' then raise sqlstate 'PT423' using message='Orders paused'; end if;
 elsif tg_table_name='bm_wallet_links' then
   if exists(select from public.bm_admins where user_id in (uid,new.secondary_id))
      or exists(select from public.bm_restrictions where user_id=new.secondary_id)
   then raise sqlstate 'PT403' using message='Link unavailable'; end if;
 end if;
 if exists(select from public.bm_restrictions where user_id=uid) then
   raise sqlstate 'PT403' using message='Account restricted';
 end if;
 return new;
end $$;
create trigger bm_guard_orders before insert on public.bm_commands for each row execute function public.bm_guard_activity();
create trigger bm_guard_posts before insert on public.market_comments for each row execute function public.bm_guard_activity();
create trigger bm_guard_links before insert on public.bm_wallet_links for each row execute function public.bm_guard_activity();
create trigger bm_guard_profiles before insert or update on public.trader_profiles for each row execute function public.bm_guard_activity();

create function public.bm_active_count() returns bigint language sql stable security invoker set search_path='' as $$
 select count(distinct user_id) from public.wallet_auth_sessions where revoked_at is null and expires_at>now()
$$;
revoke all on function public.bm_admin_decide(text,bigint,bigint,text,bigint,text),public.bm_active_count(),public.bm_guard_activity() from public,anon,authenticated;
grant execute on function public.bm_admin_decide(text,bigint,bigint,text,bigint,text),public.bm_active_count() to service_role;

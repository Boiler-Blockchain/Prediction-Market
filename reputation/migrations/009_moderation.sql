-- Shared, durable limits and a server-only moderation queue.
alter table public.market_comments add column hidden boolean not null default false;
create index bm_comments_author on public.market_comments(user_id,posted desc);
create table public.bm_reports(
  comment_id bigint references public.market_comments(id) on delete cascade,
  reporter bigint references public.users(id) on delete cascade,
  posted timestamptz not null default now(),
  reviewed timestamptz,
  primary key(comment_id,reporter)
);
create index bm_reports_recent on public.bm_reports(reporter,posted desc);
create table public.bm_moderation(
  id bigint generated always as identity primary key,
  comment_id bigint not null references public.market_comments(id) on delete cascade,
  decision text not null check(decision in ('hide','restore','dismiss')),
  recorded timestamptz not null default now()
);
alter table public.bm_reports enable row level security;
alter table public.bm_moderation enable row level security;
revoke all on public.bm_reports,public.bm_moderation from public,anon,authenticated,service_role;
grant select on public.bm_reports,public.bm_moderation to service_role;

create function public.bm_guard_comment() returns trigger language plpgsql security definer set search_path='' as $$
begin
  perform 1 from public.users where id=new.user_id for update;
  if (select count(*) from public.market_comments where user_id=new.user_id and posted>now()-interval '60 seconds')>=6
    or exists(select from public.market_comments where user_id=new.user_id and posted>now()-interval '5 minutes'
      and lower(regexp_replace(btrim(message),'[[:space:]]+',' ','g'))=lower(regexp_replace(btrim(new.message),'[[:space:]]+',' ','g')))
  then raise sqlstate 'PT429' using message='Comment cooldown'; end if;
  return new;
end $$;
revoke all on function public.bm_guard_comment() from public,anon,authenticated;
create trigger bm_comment_limits before insert on public.market_comments
for each row execute function public.bm_guard_comment();

create function public.bm_report(uid bigint,contract integer,target_id bigint) returns text
language plpgsql security definer set search_path='' as $$
begin
  perform 1 from public.users where id=uid for update;
  if not found then return 'invalid'; end if;
  perform 1 from public.market_comments where id=target_id and market=contract and user_id<>uid and not hidden for update;
  if not found then return 'invalid'; end if;
  if exists(select from public.bm_reports where comment_id=target_id and reporter=uid) then return 'duplicate'; end if;
  if (select count(*) from public.bm_reports where reporter=uid and posted>now()-interval '1 hour')>=10 then return 'limited'; end if;
  insert into public.bm_reports(comment_id,reporter) values(target_id,uid);
  return 'ok';
end $$;

create function public.bm_review(target_id bigint,choice text) returns boolean
language plpgsql security definer set search_path='' as $$
begin
  if choice is null or choice not in ('hide','restore','dismiss') then return false; end if;
  perform 1 from public.market_comments where id=target_id for update;
  if not found then return false; end if;
  if choice<>'dismiss' then
    update public.market_comments set hidden=(choice='hide') where id=target_id;
  end if;
  update public.bm_reports set reviewed=now() where comment_id=target_id and reviewed is null;
  insert into public.bm_moderation(comment_id,decision) values(target_id,choice);
  return true;
end $$;
revoke all on function public.bm_report(bigint,integer,bigint),public.bm_review(bigint,text) from public,anon,authenticated;
grant execute on function public.bm_report(bigint,integer,bigint),public.bm_review(bigint,text) to service_role;

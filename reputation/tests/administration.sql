begin;
create schema bm_test;
create table bm_test.users(id bigint primary key,wallet_address text);
insert into bm_test.users select i,'0x'||repeat(i::text,40) from generate_series(1,4)i;
create table bm_test.wallet_auth_sessions(user_id bigint,id_hash text,revoked_at timestamptz,expires_at timestamptz default now()+interval '1 hour');
insert into bm_test.wallet_auth_sessions(user_id,id_hash) values(1,'a'),(2,'b'),(3,'c'),(1,'linked');
create table bm_test.bm_commands(actor_id bigint,body jsonb);
create table bm_test.market_comments(user_id bigint);
create table bm_test.trader_profiles(user_id bigint);
create table bm_test.bm_wallet_links(primary_id bigint,secondary_id bigint);
create function bm_test.bm_review(bigint,text) returns boolean language sql as 'select true';
-- INSERT_MIGRATION
insert into bm_test.bm_admins(user_id) values(1),(2);
grant usage on schema bm_test to service_role;
grant select on bm_test.wallet_auth_sessions to service_role;
grant insert on bm_test.bm_commands,bm_test.market_comments,bm_test.bm_wallet_links to service_role;
set local role service_role;
do $$
begin
 assert bm_test.bm_active_count()=3;
 assert bm_test.bm_admin_decide('a',2,0,'pause',null,'test')='forbidden';
 assert bm_test.bm_admin_decide('c',3,0,'pause',null,'test')='forbidden';
 assert bm_test.bm_admin_decide('a',1,0,'suspend',2,'test')='invalid';
 assert bm_test.bm_admin_decide('a',1,0,'pause',null,'test')='ok';
 assert bm_test.bm_admin_decide('b',2,0,'resume',null,'test')='stale';
 begin
 insert into bm_test.bm_commands values(3,'{"op":"order"}');
 raise exception 'pause failed';
 exception when sqlstate 'PT423' then null; end;
 insert into bm_test.bm_commands values(3,'{"op":"cancel"}'),(3,'{"op":"resolve"}');
 assert bm_test.bm_admin_decide('b',2,1,'resume',null,'test')='ok';
 assert bm_test.bm_admin_decide('linked',1,2,'suspend',3,'test')='ok';
 begin
 insert into bm_test.bm_commands values(3,'{"op":"order"}');
 raise exception 'restriction failed';
 exception when sqlstate 'PT403' then null; end;
 begin
 insert into bm_test.market_comments values(3);
 raise exception 'restriction failed';
 exception when sqlstate 'PT403' then null; end;
 begin
 insert into bm_test.bm_wallet_links values(4,1);
 raise exception 'admin link';
 exception when sqlstate 'PT403' then null; end;
 insert into bm_test.bm_commands values(3,'{"op":"cancel"}');
 assert bm_test.bm_admin_decide('b',2,3,'reinstate',3,'test')='ok';
 insert into bm_test.bm_commands values(3,'{"op":"order"}');
 assert bm_test.bm_admin_decide('a',1,4,'hide',1,'test')='ok';
 assert (select count(*)=5 from bm_test.bm_admin_log);
end $$;
select 'passed' as checks;
rollback;

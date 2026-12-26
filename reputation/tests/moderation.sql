begin;
create schema bm_test;
create table bm_test.users(id bigint primary key);
create table bm_test.market_comments(id bigint generated always as identity primary key,user_id bigint,market int,message text,posted timestamptz default now());
insert into bm_test.users values(1),(2),(3);
-- Substitute public. with bm_test. in migration 009 before running in this transaction.
-- MIGRATION_009
grant usage on schema bm_test to service_role;
grant select,insert on bm_test.market_comments to service_role;
set local role service_role;
do $$
declare r record;
begin
insert into bm_test.market_comments(user_id,market,message) values(1,1,'Hello world');
begin
insert into bm_test.market_comments(user_id,market,message) values(1,2,' HELLO  world ');
raise exception 'duplicate accepted';
exception when sqlstate 'PT429' then null;
end;
assert bm_test.bm_report(1,1,1)='invalid';
assert bm_test.bm_report(2,2,1)='invalid';
assert bm_test.bm_report(2,1,1)='ok';
assert bm_test.bm_report(2,1,1)='duplicate';
assert not (select hidden from bm_test.market_comments where id=1);
assert bm_test.bm_review(1,'hide');
assert (select hidden from bm_test.market_comments where id=1);
assert bm_test.bm_report(2,1,1)='invalid';
assert bm_test.bm_review(1,'restore');
assert not (select hidden from bm_test.market_comments where id=1);
assert (select count(*)=2 from bm_test.bm_moderation);
insert into bm_test.market_comments(user_id,market,message) select 1,1,i::text from generate_series(1,5) i;
begin
insert into bm_test.market_comments(user_id,market,message) values(1,1,'seventh');
raise exception 'spam accepted';
exception when sqlstate 'PT429' then null;
end;
insert into bm_test.market_comments(user_id,market,message,posted) select 3,1,'old'||i,now()-interval '1 day' from generate_series(1,11) i;
for r in select id from bm_test.market_comments where message like 'old%' order by id limit 9 loop
  assert bm_test.bm_report(2,1,r.id)='ok';
end loop;
assert bm_test.bm_report(2,1,(select max(id) from bm_test.market_comments))='limited';
end $$;
select 'passed' as checks;
rollback;

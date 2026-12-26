import {tables,inspectSnapshot} from './backup.mjs'

// Only a database owner on a fresh, migrated project runs this transaction.
// Embed raw JSON as base64 so user-entered fields never become SQL syntax.
export function recoverySQL(text){
  inspectSnapshot(text)
  const all=[...tables,'wallet_auth_sessions','wallet_auth_challenges']
  const restore=tables.filter(t=>!['bm_controls','bm_admins'].includes(t))
  const identities=['users','markets','trades','market_comments','bm_moderation']
  const safe=Buffer.from(text,'utf8').toString('base64')
  return `begin;
set local lock_timeout = '5s';
set local search_path = pg_catalog;
lock table ${all.map(t=>'public.'+t).join(', ')} in access exclusive mode;
do $restore$
declare
  backup jsonb := convert_from(decode('${safe}','base64'),'UTF8')::jsonb;
  items jsonb := backup->'tables';
  next_id bigint;
begin
  if (backup->>'format')::integer is distinct from 1 or
     (select count(*) from public.bm_controls where revision=0 and not paused)<>1
     or ${all.filter(t=>t!=='bm_controls').map(t=>'exists(select from public.'+t+')').join('\n     or ')}
  then raise exception 'Restore requires a fresh, empty database with migrations 001 through 011'; end if;

  -- Do not apply present-day posting cooldowns to historical messages.
  alter table public.market_comments disable trigger bm_comment_limits;
${restore.map(t=>`  insert into public.${t} overriding system value
    select * from jsonb_populate_recordset(null::public.${t},items->'${t}');
  if exists(
    (select to_jsonb(x) from public.${t} x except all select value from jsonb_array_elements(items->'${t}'))
    union all
    (select value from jsonb_array_elements(items->'${t}') except all select to_jsonb(x) from public.${t} x)
  ) then raise exception 'Recovery mismatch in ${t}'; end if;`).join('\n')}
  alter table public.market_comments enable trigger bm_comment_limits;
${identities.map(t=>`  select coalesce(max(id),0)+1 into next_id from public.${t};
  execute format('alter table public.${t} alter column id restart with %s',next_id);`).join('\n')}
  -- Keep trading paused until reviewed. Re-authorize admins separately.
  update public.bm_controls set paused=true, revision=(items->'bm_controls'->0->>'revision')::bigint;
end $restore$;
commit;`
}

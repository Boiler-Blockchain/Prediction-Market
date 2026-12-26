-- One statement uses a single MVCC snapshot. Return text to preserve exact decimal and bigint values.
create function public.bm_snapshot_v1() returns text language sql stable security invoker set search_path='' as $$
  select jsonb_build_object('format',1,'saved',statement_timestamp(),'tables',jsonb_build_object(
    'users',coalesce((select jsonb_agg(r) from public.users r),'[]'::jsonb),
    'markets',coalesce((select jsonb_agg(r) from public.markets r),'[]'::jsonb),
    'trades',coalesce((select jsonb_agg(r) from public.trades r),'[]'::jsonb),
    'reputation_snapshots',coalesce((select jsonb_agg(r) from public.reputation_snapshots r),'[]'::jsonb),
    'bm_commands',coalesce((select jsonb_agg(r order by r.seq) from public.bm_commands r),'[]'::jsonb),
    'trader_profiles',coalesce((select jsonb_agg(r) from public.trader_profiles r),'[]'::jsonb),
    'trader_preferences',coalesce((select jsonb_agg(r) from public.trader_preferences r),'[]'::jsonb),
    'market_comments',coalesce((select jsonb_agg(r) from public.market_comments r),'[]'::jsonb),
    'price_alerts',coalesce((select jsonb_agg(r) from public.price_alerts r),'[]'::jsonb),
    'bm_wallet_links',coalesce((select jsonb_agg(r) from public.bm_wallet_links r),'[]'::jsonb),
    'bm_reports',coalesce((select jsonb_agg(r) from public.bm_reports r),'[]'::jsonb),
    'bm_moderation',coalesce((select jsonb_agg(r) from public.bm_moderation r),'[]'::jsonb),
    'bm_restrictions',coalesce((select jsonb_agg(r) from public.bm_restrictions r),'[]'::jsonb),
    'bm_admin_log',coalesce((select jsonb_agg(r) from public.bm_admin_log r),'[]'::jsonb),
    'bm_controls',coalesce((select jsonb_agg(r) from public.bm_controls r),'[]'::jsonb),
    'bm_admins',coalesce((select jsonb_agg(r) from public.bm_admins r),'[]'::jsonb)
  ))::text
$$;
revoke all on function public.bm_snapshot_v1() from public,anon,authenticated;
grant execute on function public.bm_snapshot_v1() to service_role;

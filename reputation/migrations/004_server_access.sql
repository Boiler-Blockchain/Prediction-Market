-- Explicit Data API grants for the Next.js service on new Supabase projects.
grant select, insert on public.users to service_role;
grant select, insert, update on public.wallet_auth_challenges, public.wallet_auth_sessions to service_role;
grant select on public.markets, public.trades, public.reputation_snapshots to service_role;
grant usage, select on sequence public.users_id_seq to service_role;
-- Journal mutations must go through the serialized commit procedure.
revoke insert, update, delete, truncate, references, trigger on public.bm_commands from service_role;
create index idx_trades_market_id on public.trades(market_id);
create index idx_wallet_sessions_user on public.wallet_auth_sessions(user_id);

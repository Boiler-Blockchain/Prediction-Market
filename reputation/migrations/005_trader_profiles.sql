create table public.trader_profiles (
  user_id bigint primary key references public.users(id) on delete cascade,
  username text not null check (username ~ '^[A-Za-z][A-Za-z0-9_]{2,19}$'),
  avatar smallint not null check (avatar between 0 and 7),
  bio text not null default '' check (char_length(bio) <= 120)
);
create unique index trader_profiles_handle on public.trader_profiles (lower(username));
alter table public.trader_profiles enable row level security;
revoke all on public.trader_profiles from public, anon, authenticated, service_role;
grant select, insert, update on public.trader_profiles to service_role;

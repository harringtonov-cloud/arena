-- Схема legends отделена от public: Supabase не публикует её через REST, а RLS закрывает таблицы от ключа anon.
create schema if not exists legends;
create extension if not exists citext;

create table if not exists legends.accounts (
  id uuid primary key default gen_random_uuid(),
  nickname citext not null unique,
  password_hash text not null,
  avatar text not null default 'a1',
  xp integer not null default 0 check (xp >= 0),
  banned boolean not null default false,
  created_at timestamptz not null default now(),
  last_login timestamptz
);

create table if not exists legends.refresh_tokens (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references legends.accounts(id) on delete cascade,
  token_hash text not null unique,
  family uuid not null,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists refresh_tokens_family_idx on legends.refresh_tokens(family);
create index if not exists refresh_tokens_account_idx on legends.refresh_tokens(account_id);

create table if not exists legends.matches (
  id uuid primary key,
  started_at timestamptz not null,
  duration_s integer not null check (duration_s >= 0),
  winner smallint not null check (winner in (0, 1)),
  created_at timestamptz not null default now()
);

create table if not exists legends.match_players (
  match_id uuid not null references legends.matches(id) on delete cascade,
  account_id uuid not null references legends.accounts(id) on delete cascade,
  hero_id text not null,
  team smallint not null check (team in (0, 1)),
  kills integer not null default 0,
  deaths integer not null default 0,
  gold integer not null default 0,
  level integer not null default 1,
  won boolean not null,
  xp_gain integer not null default 0,
  primary key (match_id, account_id)
);
create index if not exists match_players_account_idx on legends.match_players(account_id);

alter table legends.accounts enable row level security;
alter table legends.refresh_tokens enable row level security;
alter table legends.matches enable row level security;
alter table legends.match_players enable row level security;

-- Фаза 9: друзья, блокировки, жалобы, мут.
alter table legends.accounts add column if not exists muted_until timestamptz;

create table if not exists legends.friendships (
  requester uuid not null references legends.accounts(id) on delete cascade,
  addressee uuid not null references legends.accounts(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted')),
  created_at timestamptz not null default now(),
  primary key (requester, addressee),
  check (requester <> addressee)
);
create index if not exists friendships_addressee_idx on legends.friendships(addressee);

create table if not exists legends.blocks (
  blocker uuid not null references legends.accounts(id) on delete cascade,
  blocked uuid not null references legends.accounts(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker, blocked),
  check (blocker <> blocked)
);
create index if not exists blocks_blocked_idx on legends.blocks(blocked);

create table if not exists legends.reports (
  id uuid primary key default gen_random_uuid(),
  reporter uuid not null references legends.accounts(id) on delete cascade,
  target uuid not null references legends.accounts(id) on delete cascade,
  reason text not null check (reason in ('cheating', 'abuse', 'afk', 'spam', 'other')),
  details text not null default '' check (char_length(details) <= 300),
  match_id uuid,
  status text not null default 'open' check (status in ('open', 'resolved', 'dismissed')),
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);
create index if not exists reports_status_idx on legends.reports(status, created_at desc);
create index if not exists reports_reporter_idx on legends.reports(reporter, created_at desc);

alter table legends.friendships enable row level security;
alter table legends.blocks enable row level security;
alter table legends.reports enable row level security;

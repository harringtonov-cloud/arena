create table if not exists accounts (
  name text primary key,
  data jsonb not null
);
alter table accounts enable row level security;

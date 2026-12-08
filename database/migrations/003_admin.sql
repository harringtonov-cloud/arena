-- Фаза 10: роль администратора и журнал действий.
alter table legends.accounts add column if not exists is_admin boolean not null default false;

create table if not exists legends.admin_audit (
  id bigserial primary key,
  admin_id uuid references legends.accounts(id) on delete set null,
  admin_nick text not null,
  action text not null,
  target text not null default '',
  details text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists admin_audit_created_idx on legends.admin_audit(created_at desc);
alter table legends.admin_audit enable row level security;

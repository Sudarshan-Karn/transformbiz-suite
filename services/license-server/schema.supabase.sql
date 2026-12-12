-- Supabase (Postgres). Paste into the SQL editor and run once.
create table if not exists licenses (
  key         text primary key,
  mark        text not null unique,
  buyer_name  text,
  buyer_email text,
  business    text,
  order_ref   text,
  apps        text not null default '["*"]',
  domains     text not null default '[]',
  max_domains integer not null default 2,
  status      text not null default 'active',
  notes       text,
  created_at  text not null
);
create index if not exists licenses_order on licenses (order_ref);

create table if not exists license_events (
  id      bigint generated always as identity primary key,
  key     text not null,
  domain  text not null,
  app     text not null,
  result  text not null,
  build   text,
  country text,
  at      text not null
);
create index if not exists license_events_key on license_events (key, at);

-- Row level security on with no policies: only the service key (used by the Worker) can read or
-- write. The public anon key can see nothing, so buyers' details stay private.
alter table licenses enable row level security;
alter table license_events enable row level security;

create table if not exists app_kv (
  name text primary key,
  value text not null
);

create table if not exists admin_sessions (
  token_hash text primary key,
  expires_at timestamptz not null
);

create table if not exists duel_rankings (
  id integer primary key,
  payload jsonb not null,
  updated_at timestamptz not null default now()
);

create table if not exists participation_snapshot (
  id integer primary key,
  payload jsonb not null,
  saved_at timestamptz not null default now()
);

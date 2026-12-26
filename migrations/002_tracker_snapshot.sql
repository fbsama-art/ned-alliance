create table if not exists tracker_snapshot (
  id integer primary key,
  roster jsonb,
  participation jsonb,
  saved_at timestamptz,
  attempted_at timestamptz,
  quota_blocked_until timestamptz,
  last_status text
);

insert into tracker_snapshot (id)
values (1)
on conflict (id) do nothing;

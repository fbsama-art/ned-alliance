-- Secret name to the time its daily quota resets. Key values are never stored.
alter table tracker_snapshot
  add column if not exists key_blocks jsonb not null default '{}'::jsonb;

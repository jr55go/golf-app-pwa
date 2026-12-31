-- Optional Supabase schema for Keep. SQLite remains the default store.
-- Apply this in the Supabase SQL editor before setting SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.
-- The service role key stays on the server. Do not put it in the browser or commit it.

create table if not exists keep_settings (
  key text primary key,
  value text not null
);

create table if not exists pillars (
  id integer primary key,
  name text not null,
  sort_order integer not null
);

create table if not exists elements (
  id integer primary key,
  pillar_id integer not null references pillars(id),
  title text not null,
  sort_order integer not null,
  developed integer not null default 0
);

create table if not exists actions (
  id integer primary key,
  element_id integer not null references elements(id) on delete cascade,
  title text not null,
  sort_order integer not null
);

create table if not exists feed_days (
  date text primary key,
  created_at text not null,
  refresh_count integer not null default 0
);

create table if not exists feed_cards (
  id integer primary key,
  date text not null,
  element_id integer not null references elements(id),
  position integer not null,
  kind text not null,
  payload text not null,
  status text not null check (status in ('active', 'done')),
  action_id integer,
  completed_at text
);

create table if not exists goal_completions (
  id integer primary key,
  date text not null,
  element_id integer not null references elements(id),
  action_id integer,
  card_id integer,
  note text,
  completed_at text not null
);

create table if not exists content_cache (
  key text primary key,
  fetched_at text not null,
  payload text not null
);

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
  completed_at text not null,
  action_title text,
  planned_start text,
  planned_end text,
  values_json text,
  timezone text
);

alter table feed_cards add column if not exists planned_start text;
alter table feed_cards add column if not exists planned_end text;
alter table feed_cards add column if not exists swapped integer not null default 0;
alter table goal_completions add column if not exists action_title text;
alter table goal_completions add column if not exists planned_start text;
alter table goal_completions add column if not exists planned_end text;
alter table goal_completions add column if not exists values_json text;
alter table goal_completions add column if not exists timezone text;

create table if not exists daily_plans (
  date text primary key,
  payload text not null,
  created_at text not null
);

create table if not exists plan_swaps (
  id integer primary key,
  card_id integer,
  date text not null,
  from_what text,
  to_what text,
  swapped_at text not null
);

create table if not exists content_cache (
  key text primary key,
  fetched_at text not null,
  payload text not null
);

create table if not exists feed_stream (
  date text not null,
  idx integer not null,
  slot_id text not null,
  kind text not null,
  card_id integer,
  filler_id text,
  pillar text,
  banner text,
  locked integer not null default 0,
  primary key (date, idx)
);

create table if not exists card_skips (
  date text not null,
  card_id integer not null,
  skips integer not null default 0,
  locked integer not null default 0,
  pending_return integer not null default 0,
  primary key (date, card_id)
);

create table if not exists skip_appearances (
  date text not null,
  slot_id text not null,
  card_id integer not null,
  primary key (date, slot_id)
);

create table if not exists filler_seen (
  filler_id text not null,
  date text not null,
  primary key (filler_id, date)
);

create table if not exists filler_xp (
  date text not null,
  slot_id text not null,
  primary key (date, slot_id)
);

create table if not exists player_state (
  id integer primary key,
  xp integer not null default 0,
  level integer not null default 1,
  combo real not null default 1,
  streak integer not null default 0,
  last_streak_date text not null default '',
  cards_since_skip integer not null default 0
);

create table if not exists daily_quests (
  date text not null,
  quest_id text not null,
  title text not null,
  target integer not null,
  progress integer not null default 0,
  done integer not null default 0,
  primary key (date, quest_id)
);

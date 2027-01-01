-- Anonymous gameplay events (CLAUDE.md §14). The browser's anon key may only INSERT.
-- Run once in the Supabase SQL editor (or `supabase db push`).

create table if not exists public.events (
  id bigserial primary key,
  ts timestamptz not null default now(),
  day_kst date not null default (now() at time zone 'Asia/Seoul')::date,
  anon_id uuid not null,
  run_id uuid,
  name text not null,
  props jsonb not null default '{}',
  app_version text not null,
  constraint events_name_known check (name in (
    'app_open', 'run_start', 'month_advance', 'decision', 'tournament_end', 'season_complete',
    'draft_result', 'run_complete', 'share_click', 'ad_button_click',
    'tutorial_start', 'tutorial_discover', 'tutorial_choice', 'tutorial_win', 'tutorial_complete', 'highlight_skip',
    'showdown_shown', 'showdown_choice', 'position_test', 'memo_set', 'memo_hit'
  )),
  constraint events_props_small check (octet_length(props::text) <= 2000),
  constraint events_version_short check (char_length(app_version) <= 32)
);

create index if not exists events_day_name on public.events (day_kst, name);
create index if not exists events_run on public.events (run_id);

alter table public.events enable row level security;

-- Insert only. No select/update/delete policy exists, so the anon key can't read anything back.
drop policy if exists events_anon_insert on public.events;
create policy events_anon_insert on public.events
  for insert to anon
  with check (ts > now() - interval '1 minute' and ts < now() + interval '1 minute');

revoke all on public.events from anon, authenticated;
grant insert (anon_id, run_id, name, props, app_version) on public.events to anon;
grant usage on sequence public.events_id_seq to anon;

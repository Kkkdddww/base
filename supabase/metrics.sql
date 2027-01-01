-- Metric queries (CLAUDE.md §14). Run with the service role / dashboard, never from the app.

-- Daily visitors (DAU, KST).
select day_kst, count(distinct anon_id) as dau
from events where name = 'app_open'
group by day_kst order by day_kst desc;

-- Deploy gate: DAU >= 300 for 7 days in a row. Returns the latest streak length.
with d as (
  select day_kst, count(distinct anon_id) >= 300 as ok
  from events where name = 'app_open' group by day_kst
), g as (
  select day_kst, ok, day_kst - (row_number() over (partition by ok order by day_kst))::int as grp from d
)
select min(day_kst) as streak_from, max(day_kst) as streak_to, count(*) as days
from g where ok group by grp order by streak_to desc limit 1;

-- First-season completion rate by start day: runs started that day that reached season_complete(year=1).
select s.day_kst,
       count(distinct s.run_id) as runs,
       count(distinct c.run_id) as completed_year1,
       round(100.0 * count(distinct c.run_id) / nullif(count(distinct s.run_id), 0), 1) as pct
from events s
left join events c on c.run_id = s.run_id and c.name = 'season_complete' and (c.props->>'year')::int = 1
where s.name = 'run_start'
group by s.day_kst order by s.day_kst desc;

-- Tutorial funnel by first-visit day: started → won the practice game → finished → played a month.
select s.day_kst,
       count(distinct s.anon_id) as started,
       count(distinct w.anon_id) as won,
       count(distinct c.anon_id) as completed,
       count(distinct m.anon_id) as played_a_month
from events s
left join events w on w.anon_id = s.anon_id and w.name = 'tutorial_win'
left join events c on c.anon_id = s.anon_id and c.name = 'tutorial_complete'
left join events m on m.anon_id = s.anon_id and m.name = 'month_advance'
where s.name = 'tutorial_start'
group by s.day_kst order by s.day_kst desc;

-- Drop-off curve: the last month each run reached (month_advance), as run-month 1..36.
with last as (
  select run_id, max(((props->>'year')::int - 1) * 12 + ((props->>'month')::int + 9) % 12 + 1) as run_month
  from events where name = 'month_advance' group by run_id
)
select run_month, count(*) as runs_stopped_here from last group by run_month order by run_month;

-- D1 return: visitors whose first day was D who came back on D+1.
with first as (select anon_id, min(day_kst) as d0 from events where name = 'app_open' group by anon_id)
select f.d0, count(*) as new_visitors,
       count(*) filter (where exists (
         select 1 from events e where e.anon_id = f.anon_id and e.name = 'app_open' and e.day_kst = f.d0 + 1
       )) as returned_d1
from first f group by f.d0 order by f.d0 desc;

-- Difficulty check: tournament results by year, next to the targets in CLAUDE.md §20.7.
select props->>'year' as year, props->>'tournament' as tournament, props->>'result' as result, count(*)
from events where name = 'tournament_end'
group by 1, 2, 3 order by 1, 2, 4 desc;

-- What a season held: wins, awakenings and goals met, by year.
select props->>'year' as year, count(*) as seasons,
       round(avg((props->>'wins')::numeric), 1) as wins,
       round(avg((props->>'awakenings')::numeric), 1) as awakenings,
       round(avg((props->>'goals')::numeric), 1) as goals
from events where name = 'season_complete' group by 1 order by 1;

-- 승부처: what managers press ('auto', 'rest' = 맡기기), and how often it was what the hint said.
select props->>'action' as action, count(*) as pressed,
       round(100.0 * count(*) filter (where (props->>'hintMatch')::boolean) / count(*), 1) as pct_with_hint
from events where name = 'showdown_choice' group by 1 order by 2 desc;

-- 감독 메모: guesses judged and how many were right, by tag.
select props->>'tag' as tag, count(*) as judged,
       round(100.0 * count(*) filter (where (props->>'hit')::boolean) / count(*), 1) as pct_hit
from events where name = 'memo_hit' group by 1 order by 2 desc;

-- Shares per run and ad demand by placement.
select count(*) filter (where name = 'share_click')::float / nullif(count(*) filter (where name = 'run_start'), 0) as shares_per_run
from events;
select props->>'placement' as placement, count(*) from events where name = 'ad_button_click' group by 1 order by 2 desc;

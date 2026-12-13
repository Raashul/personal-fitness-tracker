-- Weeks now run Sunday to Saturday. Regroup each Monday-start plan's live sessions into the
-- Sunday-start weeks their dates fall in, keeping session ids so session_logs links still hold.
-- Days no old plan covered become "Not planned" rest days. A week that already has a
-- Sunday-start plan keeps it. Then the Monday-start rows go.
WITH monday_live AS (
  SELECT DISTINCT ON (week_start) *
  FROM week_plans
  WHERE extract(isodow FROM week_start::date) = 1
  ORDER BY week_start, version DESC
),
moved AS (
  SELECT DISTINCT ON (x.d)
    x.d,
    x.d - extract(dow FROM x.d)::int AS new_start,
    p.id AS plan_id,
    s.value AS session
  FROM monday_live p
  CROSS JOIN LATERAL jsonb_array_elements(p.sessions) AS s(value)
  CROSS JOIN LATERAL (SELECT (s.value->>'date')::date AS d) AS x
  ORDER BY x.d, p.week_start DESC
),
weeks AS (
  -- The old plan that contributes the most days to a week supplies its summary and flags.
  SELECT DISTINCT ON (m.new_start) m.new_start, m.plan_id, count(*) AS days
  FROM moved m JOIN monday_live p ON p.id = m.plan_id
  GROUP BY m.new_start, m.plan_id, p.week_start
  ORDER BY m.new_start, count(*) DESC, p.week_start DESC
)
INSERT INTO week_plans (id, week_start, quarter, week_number, version, source, is_deload, summary, sessions)
SELECT
  gen_random_uuid()::text,
  to_char(w.new_start, 'YYYY-MM-DD'),
  to_char(w.new_start, 'YYYY') || '-Q' || extract(quarter FROM w.new_start),
  (w.new_start - (q.qs + (7 - extract(dow FROM q.qs)::int) % 7)) / 7 + 1,
  1,
  p.source,
  p.is_deload,
  CASE WHEN w.days >= 4 THEN p.summary
    ELSE 'Moved here when weeks changed to start on Sunday. The rest of this week is not planned yet.' END,
  (
    SELECT jsonb_agg(
      coalesce(m.session, jsonb_build_object(
        'id', gen_random_uuid()::text,
        'status', 'planned',
        'logId', null,
        'date', to_char(dd.day, 'YYYY-MM-DD'),
        'kind', 'rest',
        'title', 'Not planned',
        'items', '[]'::jsonb,
        'note', 'Not part of a plan.',
        'critical', false
      )) ORDER BY dd.day)
    FROM generate_series(0, 6) AS g(i)
    CROSS JOIN LATERAL (SELECT w.new_start + g.i AS day) AS dd
    LEFT JOIN moved m ON m.d = dd.day
  )
FROM weeks w
JOIN monday_live p ON p.id = w.plan_id
CROSS JOIN LATERAL (SELECT date_trunc('quarter', w.new_start)::date AS qs) AS q
WHERE NOT EXISTS (SELECT 1 FROM week_plans e WHERE e.week_start = to_char(w.new_start, 'YYYY-MM-DD'));
--> statement-breakpoint
DELETE FROM week_plans WHERE extract(isodow FROM week_start::date) = 1;

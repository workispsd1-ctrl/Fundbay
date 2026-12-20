-- Assessments taken before 0016 have no scoring snapshot. Record what they were actually scored with:
-- every question weight 1, weaker-factor-leads with 25%, and each answer's points at the time.
-- Option points were not changed between 0015 and now (0016-0019 only added weights and new questions),
-- so the current options of the questions they answered are the ones they were scored on.
-- An existing investor's result stays on these weights until they retake the questionnaire.
update public.risk_assessments a
   set scoring = jsonb_build_object(
         'method', 'weaker_leads', 'capacity_weight', 50, 'nudge', 25, 'backfilled', true,
         'questions', (
           select coalesce(jsonb_object_agg(q.id, jsonb_build_object(
                    'dimension', q.dimension, 'weight', 1,
                    'points', (q.options->((a.answers->>q.id)::int)->>'points')::numeric,
                    'max', (select max((o->>'points')::numeric) from jsonb_array_elements(q.options) o))), '{}')
           from public.risk_questions q
           where a.answers ? q.id))
 where a.scoring is null;

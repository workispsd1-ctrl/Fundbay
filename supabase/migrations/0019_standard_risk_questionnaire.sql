-- Standard risk questionnaire for every investor, with default weights.
-- Covers the usual suitability factors: age, horizon, income, dependents, liabilities, emergency savings,
-- share of wealth (capacity) and reaction to losses, goal, risk/return trade-off, experience (willingness).
-- Admins can still change everything on /admin/risk-scoring.
--
-- Weights (relative importance within each factor):
--   2   time horizon, reaction to a 20% fall  - the strongest signals of whether someone can and will stay invested
--   1.5 income stability, emergency savings, loan EMIs, goal, risk/return trade-off
--   1   age, dependents, share of savings, experience (knowledge more than appetite)

insert into public.risk_questions (id, ord, dimension, prompt, help, options, weight) values
('dependents', 4, 'capacity', 'How many people depend on your income?', 'Children, a non-earning spouse or parents you support.',
 '[{"label":"None","points":4},{"label":"One","points":3},{"label":"Two or three","points":2},{"label":"Four or more","points":0}]', 1),
('liabilities', 6, 'capacity', 'What share of your monthly income goes to loan EMIs?', 'Home, car, personal and credit card loans.',
 '[{"label":"More than 40%","points":0,"flag":{"code":"high_debt","message":"Over 40% of your income goes to loan repayments. Consider paying down debt before taking market risk."}},{"label":"20% to 40%","points":1},{"label":"Less than 20%","points":3},{"label":"No loans","points":4}]', 1.5)
on conflict (id) do nothing;

update public.risk_questions q
   set ord = s.ord, weight = s.weight, active = true
  from (values
    ('age', 1, 1.0), ('horizon', 2, 2.0), ('income', 3, 1.5), ('dependents', 4, 1.0), ('emergency', 5, 1.5),
    ('liabilities', 6, 1.5), ('share', 7, 1.0),
    ('drop', 8, 2.0), ('goal', 9, 1.5), ('tradeoff', 10, 1.5), ('experience', 11, 1.0)
  ) as s(id, ord, weight)
 where q.id = s.id;

update public.risk_settings set method = 'weaker_leads', nudge = 25, capacity_weight = 50, updated_at = now(), updated_by = null where id;

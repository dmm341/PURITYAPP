-- Populate missing reading_plan_days for Psalms and Proverbs + add Mind Renewal & Romans plans
insert into reading_plans (name, description) values
  ('Mind Renewal & Freedom (14 days)', 'Key chapters on purity, peace, self-control, and walking in the Spirit'),
  ('Romans in 16 days', 'Walk through Romans one chapter a day')
on conflict (name) do nothing;

insert into reading_plan_days (plan_id, day_no, book, chapter_from, chapter_to)
select p.id, g, 'Psalms', g, g
from reading_plans p, generate_series(1, 31) g
where p.name = 'Psalms and Proverbs'
on conflict do nothing;

insert into reading_plan_days (plan_id, day_no, book, chapter_from, chapter_to)
select p.id, g, 'Romans', g, g
from reading_plans p, generate_series(1, 16) g
where p.name = 'Romans in 16 days'
on conflict do nothing;

-- I'm free app: Supabase schema
-- Run in Supabase: SQL Editor > New query > paste > Run.
-- Single-user personal app. Sign up once with email auth; every user table is locked to that user by RLS.

-- ========== 1. Scripture ==========
create table if not exists bible_verses (
  id          bigint generated always as identity primary key,
  translation text not null default 'KJV',
  book        text not null,
  book_order  int  not null,
  chapter     int  not null,
  verse       int  not null,
  text        text not null,
  unique (translation, book, chapter, verse)
);
create index if not exists bible_verses_lookup on bible_verses (translation, book_order, chapter, verse);

create table if not exists reading_plans (
  id    bigint generated always as identity primary key,
  name  text not null unique,
  description text
);
create table if not exists reading_plan_days (
  plan_id bigint references reading_plans on delete cascade,
  day_no  int not null,
  book    text not null,
  chapter_from int not null,
  chapter_to   int not null,
  primary key (plan_id, day_no)
);
create table if not exists user_plan (
  user_id    uuid primary key default auth.uid() references auth.users on delete cascade,
  plan_id    bigint references reading_plans,
  start_date date not null default current_date
);

-- ========== 2. Memory verses (spaced repetition) ==========
create table if not exists memory_verses (
  id        bigint generated always as identity primary key,
  user_id   uuid not null default auth.uid() references auth.users on delete cascade,
  reference text not null,
  text      text not null,
  box       int  not null default 0,        -- 0..4, longer gap as it rises
  due_date  date not null default current_date,
  created_at timestamptz not null default now(),
  unique (user_id, reference)
);

-- ========== 3. Content library and discovery ==========
create table if not exists sources (
  id      bigint generated always as identity primary key,
  kind    text not null check (kind in ('youtube_channel','rss','podcast','search_query')),
  name    text not null,
  url     text not null,                    -- channel RSS, feed URL, or query text
  active  boolean not null default true,
  created_at timestamptz not null default now(),
  unique (kind, url)
);

create table if not exists content_items (
  id          bigint generated always as identity primary key,
  source_id   bigint references sources on delete set null,
  kind        text not null check (kind in ('sermon','worship','article','devotional')),
  title       text not null,
  url         text not null unique,
  external_id text,                         -- e.g. YouTube video ID
  description text,
  duration_min int,
  tags        text[] not null default '{}',
  ai_score    numeric(3,1) not null default 5,   -- 0-10 from the Claude filter
  status      text not null default 'pending' check (status in ('pending','approved','rejected')),
  published_at timestamptz,
  created_at  timestamptz not null default now()
);
create index if not exists content_items_status on content_items (status, ai_score desc);

create table if not exists ratings (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  item_id bigint not null references content_items on delete cascade,
  rating  smallint not null check (rating in (-1, 1)),
  rated_at timestamptz not null default now(),
  primary key (user_id, item_id)
);

create table if not exists blocked_topics (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  tag     text not null,
  primary key (user_id, tag)
);

-- Daily batch: a fixed set per day, so discovery never becomes an endless feed.
create table if not exists daily_batch (
  user_id    uuid not null default auth.uid() references auth.users on delete cascade,
  batch_date date not null default current_date,
  item_id    bigint not null references content_items on delete cascade,
  position   int not null,
  seen       boolean not null default false,
  primary key (user_id, batch_date, item_id)
);

-- ========== 4. Prayer, journal, activity, games ==========
create table if not exists prayers (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  text text not null,
  answered boolean not null default false,
  created_at timestamptz not null default now()
);
create table if not exists journal_entries (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  entry_date date not null default current_date,
  body text not null default '',
  primary key (user_id, entry_date)
);
-- One row per day per activity. Streak counts 'read' and 'memorize' only.
create table if not exists activity_log (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  day date not null default current_date,
  kind text not null check (kind in ('read','memorize','watch','pray','game')),
  count int not null default 1,
  primary key (user_id, day, kind)
);
create table if not exists game_plays (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  game text not null check (game in ('scramble','fill','quiz','match','order_books')),
  reference text,
  won boolean not null default false,
  played_at timestamptz not null default now()
);

-- ========== 5. Row Level Security ==========
alter table bible_verses      enable row level security;
alter table reading_plans     enable row level security;
alter table reading_plan_days enable row level security;
alter table sources           enable row level security;
alter table content_items     enable row level security;
alter table user_plan         enable row level security;
alter table memory_verses     enable row level security;
alter table ratings           enable row level security;
alter table blocked_topics    enable row level security;
alter table daily_batch       enable row level security;
alter table prayers           enable row level security;
alter table journal_entries   enable row level security;
alter table activity_log      enable row level security;
alter table game_plays        enable row level security;

-- Shared reference data: any signed-in user can read; the discovery job writes with the service role key.
create policy "read bible"   on bible_verses      for select to authenticated using (true);
create policy "read plans"   on reading_plans     for select to authenticated using (true);
create policy "read days"    on reading_plan_days for select to authenticated using (true);
create policy "read sources" on sources           for select to authenticated using (true);
create policy "manage sources" on sources         for all    to authenticated using (true) with check (true);
create policy "read items"   on content_items     for select to authenticated using (true);
create policy "add items"    on content_items     for insert to authenticated with check (true);
create policy "review items" on content_items     for update to authenticated using (true) with check (true);

-- Personal data: only the owner.
do $$
declare t text;
begin
  foreach t in array array['user_plan','memory_verses','ratings','blocked_topics','daily_batch',
                           'prayers','journal_entries','activity_log','game_plays']
  loop
    execute format('create policy "own rows" on %I for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid())', t);
  end loop;
end $$;

-- ========== 6. Functions ==========
-- Current streak: consecutive days with a 'read' or 'memorize' entry (today may still be empty).
create or replace function get_streak() returns int
language sql stable as $$
  with days as (
    select distinct day from activity_log
    where user_id = auth.uid() and kind in ('read','memorize')
  ),
  start as (
    select case when exists (select 1 from days where day = current_date)
                then current_date else current_date - 1 end as d
  ),
  run as (
    select d.day, d.day - (row_number() over (order by d.day desc))::int as grp
    from days d, start s where d.day <= s.d
  )
  select coalesce((
    select count(*)::int from run
    where grp = (select grp from run order by day desc limit 1)
      and (select max(day) from run) >= (select d from start)
  ), 0);
$$;

-- Daily batch: best-scoring approved items, ranked by AI score plus your channel ratings,
-- with 2 "explore" picks so the app doesn't narrow to a few voices.
-- Disliked-channel rule: two net Skips and a source is dropped.
create or replace function build_daily_batch(p_n int default 8) returns setof daily_batch
language plpgsql as $$
declare uid uuid := auth.uid();
begin
  if not exists (select 1 from daily_batch where user_id = uid and batch_date = current_date) then
    insert into daily_batch (user_id, batch_date, item_id, position)
    with src as (
      select c.source_id, sum(r.rating) as net
      from ratings r join content_items c on c.id = r.item_id
      where r.user_id = uid group by c.source_id
    ),
    cand as (
      select c.id, c.ai_score + coalesce(s.net, 0) * 1.5 as sc
      from content_items c
      left join src s on s.source_id = c.source_id
      where c.status = 'approved'
        and coalesce(s.net, 0) > -2
        and not (c.tags && coalesce((select array_agg(tag) from blocked_topics where user_id = uid), '{}'))
        and not exists (select 1 from ratings r where r.user_id = uid and r.item_id = c.id)
        and not exists (select 1 from daily_batch d where d.user_id = uid and d.item_id = c.id)
    ),
    top as (select id from cand order by sc desc limit greatest(p_n - 2, 1)),
    explore as (select id from cand where id not in (select id from top) order by random() limit 2)
    select uid, current_date, id, (row_number() over ())::int
    from (select id from top union all select id from explore) picked;
  end if;
  return query select * from daily_batch
    where user_id = uid and batch_date = current_date order by position;
end $$;

-- ========== 7. Starter data ==========
insert into reading_plans (name, description) values
  ('Gospel of John in 21 days', 'One chapter a day'),
  ('Psalms and Proverbs', 'A Psalm and a Proverb each day')
on conflict (name) do nothing;

insert into reading_plan_days (plan_id, day_no, book, chapter_from, chapter_to)
select p.id, g, 'John', g, g
from reading_plans p, generate_series(1, 21) g
where p.name = 'Gospel of John in 21 days'
on conflict do nothing;

-- ========== 8. Grants for authenticated role ==========
grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;
grant execute on function get_streak() to authenticated;
grant execute on function build_daily_batch(int) to authenticated;

-- Ойла: AIT-тренажёр. schema.sql-дан КЕЙІН Supabase SQL Editor-да бір рет іске қосыңыз.
-- Қайта іске қосуға болады. schema.sql-дағы profiles, my_role(), is_my_student() қолданылады.

-- Жабық тапсырмаға жауап: оқушы өзі жазады (жаттығу деректері, тексеру браузерде).
create table if not exists public.ait_attempts (
  id bigint generated always as identity primary key,
  student_id uuid not null references public.profiles(id) on delete cascade,
  task_id text not null check (length(task_id) <= 40),
  skill text not null check (length(skill) <= 40),
  answer jsonb,
  correct boolean not null,
  created_at timestamptz not null default now()
);
create index if not exists ait_attempts_student on public.ait_attempts(student_id, created_at);
create index if not exists ait_attempts_task on public.ait_attempts(task_id);

-- Ашық жауап: тек серверлік функция (service role) жазады; мұғалім ait_review арқылы бағалайды.
create table if not exists public.ait_open (
  id bigint generated always as identity primary key,
  student_id uuid not null references public.profiles(id) on delete cascade,
  task_id text not null,
  lang text not null default 'kk' check (lang in ('kk','ru')),
  text text not null check (length(text) <= 4000),
  result jsonb not null,                 -- критерийлер, түсіндірме, келесі қадам
  scores jsonb not null,                 -- {критерий: AI баласы}
  confidence text not null default 'low' check (confidence in ('high','medium','low')),
  review_status text not null default 'auto' check (review_status in ('auto','needs_review','confirmed','corrected')),
  teacher_scores jsonb,                  -- {критерий: мұғалім баласы}, тек 'corrected' болса
  review_note text,
  reviewed_by uuid references public.profiles(id) on delete set null,
  reviewed_at timestamptz,
  model text,
  input_tokens int,
  output_tokens int,
  created_at timestamptz not null default now()
);
create index if not exists ait_open_student on public.ait_open(student_id, created_at desc);
create index if not exists ait_open_review on public.ait_open(review_status) where review_status = 'needs_review';

alter table public.ait_attempts enable row level security;
alter table public.ait_open enable row level security;

drop policy if exists ait_attempts_read on public.ait_attempts;
create policy ait_attempts_read on public.ait_attempts for select using (
  student_id = auth.uid() or public.is_my_student(student_id) or public.my_role() = 'methodist'
);
drop policy if exists ait_attempts_insert on public.ait_attempts;
create policy ait_attempts_insert on public.ait_attempts for insert with check (
  student_id = auth.uid() and public.my_role() = 'student'
);
-- update/delete саясаты жоқ: жауапты кейін өзгертуге болмайды.

drop policy if exists ait_open_read on public.ait_open;
create policy ait_open_read on public.ait_open for select using (
  student_id = auth.uid() or public.is_my_student(student_id) or public.my_role() = 'methodist'
);
-- ait_open кестесіне клиент жаза алмайды.

-- Мұғалім AI бағасын растайды немесе түзетеді. Әр критерий 0..5 бүтін сан болуы керек.
drop function if exists public.ait_review(bigint, boolean, jsonb, text);
create or replace function public.ait_review(open_id bigint, ok boolean, marks jsonb default null, note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare sid uuid; k text; v jsonb;
begin
  select student_id into sid from public.ait_open where id = open_id;
  if sid is null or not public.is_my_student(sid) then raise exception 'Бұл сіздің оқушыңыз емес'; end if;
  if not ok then
    if marks is null or jsonb_typeof(marks) <> 'object' then raise exception 'Баллдар керек'; end if;
    for k, v in select * from jsonb_each(marks) loop
      if jsonb_typeof(v) <> 'number' or (v::text)::numeric not between 0 and 5 or (v::text)::numeric <> floor((v::text)::numeric) or length(k) > 30 then
        raise exception 'Балл дұрыс емес: %', k;
      end if;
    end loop;
  end if;
  update public.ait_open set
    review_status = case when ok then 'confirmed' else 'corrected' end,
    teacher_scores = case when ok then null else marks end,
    review_note = left(note, 500), reviewed_by = auth.uid(), reviewed_at = now()
  where id = open_id;
end $$;
revoke all on function public.ait_review(bigint, boolean, jsonb, text) from public;
grant execute on function public.ait_review(bigint, boolean, jsonb, text) to authenticated;

-- ===================== 2-нұсқа: мыңдаған оқушыға дайындық =====================
-- Дағды күйі серверде есептеледі (ait/lib/core.js-тегі BKT-мен бірдей), мұғалім мен әдіскер
-- барлық жауапты емес, дайын қорытындыны оқиды. Қайта іске қосуға болады.

create index if not exists profiles_curator on public.profiles(curator_id);
create index if not exists ait_open_time on public.ait_open(created_at);

alter table public.ait_attempts add column if not exists guess double precision not null default 0.25;
do $$ begin
  alter table public.ait_attempts add constraint ait_attempts_guess check (guess between 0.01 and 0.5);
exception when duplicate_object then null; end $$;
alter table public.ait_open add column if not exists skills text[] not null default '{}';
alter table public.ait_open add column if not exists max_total int not null default 1;
-- Доработка: оқушы бір жауапты кері байланыс бойынша бір рет жақсарта алады
alter table public.ait_open add column if not exists revision_of bigint references public.ait_open(id) on delete set null;
create unique index if not exists ait_open_one_revision on public.ait_open(revision_of) where revision_of is not null;

-- Дағдылар тізімі (core.js SKILLS-пен бірдей; тест тексереді)
create table if not exists public.ait_skills_meta (id text primary key, module text not null);
insert into public.ait_skills_meta(id, module) values
  ('ct.claim','ct'),('ct.assume','ct'),('ct.fallacy','ct'),('ct.evidence','ct'),('ct.infer','ct'),
  ('aw.thesis','aw'),('aw.para','aw'),('aw.counter','aw'),('aw.link','aw'),('aw.cite','aw'),
  ('rc.question','rc'),('rc.source','rc'),('rc.design','rc'),('rc.summary','rc'),
  ('qd.chart','qd'),('qd.percent','qd'),('qd.stats','qd'),('qd.corr','qd'),('qd.ai','qd'),('qd.safe','qd'),
  ('cr.ideas','cr'),('cr.constraint','cr'),('cr.user','cr')
on conflict (id) do update set module = excluded.module;
-- Әзірлеудегі модуль (cr) сыныптың әлсіз дағдылар тізіміне кірмейді
alter table public.ait_skills_meta add column if not exists draft boolean not null default false;
update public.ait_skills_meta set draft = (module = 'cr');
alter table public.ait_skills_meta enable row level security;
drop policy if exists ait_skills_meta_read on public.ait_skills_meta;
create policy ait_skills_meta_read on public.ait_skills_meta for select using (true);

-- Оқушының әр дағды бойынша күйі: тек триггерлер жазады
create table if not exists public.ait_skill (
  student_id uuid not null references public.profiles(id) on delete cascade,
  skill text not null,
  p double precision not null default 0.2,
  n int not null default 0,
  ok int not null default 0,
  step int not null default 0,
  last timestamptz,
  due timestamptz,
  primary key (student_id, skill)
);
alter table public.ait_skill enable row level security;

-- RLS: функцияны әр жолға емес, сұранысқа бір рет шақыру үшін (select …) ішіне орау
drop policy if exists ait_attempts_read on public.ait_attempts;
create policy ait_attempts_read on public.ait_attempts for select using (
  student_id = (select auth.uid())
  or student_id in (select id from public.profiles where curator_id = (select auth.uid()))
  or (select public.my_role()) = 'methodist'
);
drop policy if exists ait_attempts_insert on public.ait_attempts;
create policy ait_attempts_insert on public.ait_attempts for insert with check (
  student_id = (select auth.uid()) and (select public.my_role()) = 'student'
);
drop policy if exists ait_open_read on public.ait_open;
create policy ait_open_read on public.ait_open for select using (
  student_id = (select auth.uid())
  or student_id in (select id from public.profiles where curator_id = (select auth.uid()))
  or (select public.my_role()) = 'methodist'
);
drop policy if exists ait_skill_read on public.ait_skill;
create policy ait_skill_read on public.ait_skill for select using (
  student_id = (select auth.uid())
  or student_id in (select id from public.profiles where curator_id = (select auth.uid()))
  or (select public.my_role()) = 'methodist'
);

-- BKT: core.js bkt() функциясымен бірдей (p0 0,2; learn 0,15; slip 0,1)
create or replace function public.ait_bkt(p double precision, correct boolean, guess double precision)
returns double precision language sql immutable as $$
  select least(0.999, greatest(0.001, post + (1 - post) * 0.15)) from (
    select case when correct then p * 0.9 / (p * 0.9 + (1 - p) * guess)
                else p * 0.1 / (p * 0.1 + (1 - p) * (1 - guess)) end as post
  ) x
$$;

create or replace function public.ait_review_days(step int) returns int language sql immutable as
$$ select (array[1,3,7,14])[least(greatest(step, 0), 3) + 1] $$;

-- Жабық тапсырма: core.js applyClosed
create or replace function public.ait_apply_closed(sid uuid, sk text, correct boolean, guess double precision, at timestamptz)
returns void language plpgsql security definer set search_path = public as $$
declare s public.ait_skill;
begin
  select * into s from public.ait_skill where student_id = sid and skill = sk for update;
  if not found then
    s.p := 0.2; s.n := 0; s.ok := 0; s.step := 0;
  end if;
  s.p := public.ait_bkt(s.p, correct, guess);
  s.n := s.n + 1;
  if correct then s.ok := s.ok + 1; end if;
  s.step := case when correct then least(3, s.step + case when s.n > 1 then 1 else 0 end) else 0 end;
  insert into public.ait_skill(student_id, skill, p, n, ok, step, last, due)
  values (sid, sk, s.p, s.n, s.ok, s.step, at, at + make_interval(days => public.ait_review_days(s.step)))
  on conflict (student_id, skill) do update set p = excluded.p, n = excluded.n, ok = excluded.ok,
    step = excluded.step, last = excluded.last, due = excluded.due;
end $$;

-- Ашық жауап: core.js applyOpen (үлес ≥ 0,6 болса «дұрыс», guess 0,05; step өзгермейді)
create or replace function public.ait_apply_open(sid uuid, sks text[], frac double precision, at timestamptz)
returns void language plpgsql security definer set search_path = public as $$
declare sk text; s public.ait_skill; good boolean := frac >= 0.6;
begin
  foreach sk in array sks loop
    select * into s from public.ait_skill where student_id = sid and skill = sk for update;
    if not found then s.p := 0.2; s.n := 0; s.ok := 0; s.step := 0; end if;
    s.p := public.ait_bkt(s.p, good, 0.05);
    s.n := s.n + 1;
    if good then s.ok := s.ok + 1; end if;
    insert into public.ait_skill(student_id, skill, p, n, ok, step, last, due)
    values (sid, sk, s.p, s.n, s.ok, s.step, at,
            at + make_interval(days => public.ait_review_days(case when good then least(s.step + 1, 3) else 0 end)))
    on conflict (student_id, skill) do update set p = excluded.p, n = excluded.n, ok = excluded.ok,
      last = excluded.last, due = excluded.due;
  end loop;
end $$;

-- Ашық жауаптың үлесі: мұғалім баласы AI баласынан басым (core.js fractionOf)
create or replace function public.ait_open_fraction(o public.ait_open) returns double precision
language sql immutable as $$
  select least(1.0, coalesce((select sum(greatest(0, (v)::text::numeric)) from jsonb_each(coalesce(o.teacher_scores, o.scores)) as e(k, v)), 0)
         / greatest(o.max_total, 1))
$$;

create or replace function public.ait_attempt_trg() returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform public.ait_apply_closed(new.student_id, new.skill, new.correct, new.guess, new.created_at);
  return new;
end $$;
drop trigger if exists ait_attempt_apply on public.ait_attempts;
create trigger ait_attempt_apply after insert on public.ait_attempts for each row execute function public.ait_attempt_trg();

create or replace function public.ait_open_trg() returns trigger language plpgsql security definer set search_path = public as $$
begin
  -- Кері байланыстан кейінгі доработка шеберлікке қосылмайды: ол көмекпен жазылған
  if new.revision_of is null then
    perform public.ait_apply_open(new.student_id, new.skills, public.ait_open_fraction(new), new.created_at);
  end if;
  return new;
end $$;
drop trigger if exists ait_open_apply on public.ait_open;
create trigger ait_open_apply after insert on public.ait_open for each row execute function public.ait_open_trg();

-- Бір оқушының күйін тарихтан қайта құру (мұғалім балды түзеткенде): core.js replay
create or replace function public.ait_rebuild(sid uuid) returns void language plpgsql security definer set search_path = public as $$
declare e record;
begin
  delete from public.ait_skill where student_id = sid;
  for e in
    select 0 as kind, a.id, a.created_at, a.skill, a.correct, a.guess, null::text[] as skills, null::double precision as frac
      from public.ait_attempts a where a.student_id = sid
    union all
    select 1, o.id, o.created_at, null, null, null, o.skills, public.ait_open_fraction(o)
      from public.ait_open o where o.student_id = sid and o.revision_of is null
    order by 3, 1, 2
  loop
    if e.kind = 0 then perform public.ait_apply_closed(sid, e.skill, e.correct, e.guess, e.created_at);
    else perform public.ait_apply_open(sid, e.skills, e.frac, e.created_at); end if;
  end loop;
end $$;

create or replace function public.ait_open_review_trg() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.teacher_scores is distinct from old.teacher_scores then perform public.ait_rebuild(new.student_id); end if;
  return new;
end $$;
drop trigger if exists ait_open_rebuild on public.ait_open;
create trigger ait_open_rebuild after update of teacher_scores on public.ait_open for each row execute function public.ait_open_review_trg();

revoke all on function public.ait_apply_closed(uuid, text, boolean, double precision, timestamptz) from public, authenticated, anon;
revoke all on function public.ait_apply_open(uuid, text[], double precision, timestamptz) from public, authenticated, anon;
revoke all on function public.ait_rebuild(uuid) from public, authenticated, anon;

-- Бұрын сақталған деректерден күйді бір рет құру (2-нұсқаға көшкенде)
do $$ declare r record; begin
  for r in select distinct student_id from (select student_id from public.ait_attempts union select student_id from public.ait_open) x
           where not exists (select 1 from public.ait_skill s where s.student_id = x.student_id) loop
    perform public.ait_rebuild(r.student_id);
  end loop;
end $$;

-- Оқушыға: өз күйі бір сұраныспен (бүкіл тарих емес)
create or replace function public.ait_me() returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'skills', coalesce((select jsonb_object_agg(skill, jsonb_build_object('p', p, 'n', n, 'ok', ok, 'step', step,
                 'last', floor(extract(epoch from last) * 1000), 'due', floor(extract(epoch from due) * 1000)))
               from public.ait_skill where student_id = auth.uid()), '{}'::jsonb),
    'seen', coalesce((select jsonb_object_agg(task_id, c) from (
               select task_id, count(*) c from public.ait_attempts where student_id = auth.uid() group by task_id
               union all
               select task_id, count(*) from public.ait_open where student_id = auth.uid() group by task_id) x), '{}'::jsonb),
    'days', coalesce((select jsonb_agg(d order by d) from (
               select distinct to_char(created_at at time zone 'UTC', 'YYYY-MM-DD') d from (
                 select created_at from public.ait_attempts where student_id = auth.uid() and created_at > now() - interval '120 days'
                 union all
                 select created_at from public.ait_open where student_id = auth.uid() and created_at > now() - interval '120 days') t) y), '[]'::jsonb),
    'opens', coalesce((select jsonb_agg(to_jsonb(o) - 'text' order by o.created_at) from (
               select * from public.ait_open where student_id = auth.uid() order by created_at desc limit 30) o), '[]'::jsonb)
  )
$$;

-- Мұғалімге: сынып беттеп (іздеу, offset, limit), модуль бойынша орташа және сыныптың әлсіз дағдылары
create or replace function public.ait_class(q text default '', off int default 0, lim int default 50) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid(); res jsonb;
begin
  if public.my_role() <> 'curator' then raise exception 'Тек мұғалім'; end if;
  lim := least(greatest(lim, 1), 200); off := greatest(off, 0);
  with studs as (
    select id, display_name from public.profiles
    where curator_id = me and (q = '' or display_name ilike '%' || replace(replace(q, '%', ''), '_', '') || '%')
  ), grid as (
    select s.id, m.id as skill, m.module, coalesce(k.p, 0.2) p, coalesce(k.n, 0) n, k.last
    from studs s cross join public.ait_skills_meta m
    left join public.ait_skill k on k.student_id = s.id and k.skill = m.id
  ), per as (
    select g.id, jsonb_object_agg(module, sc) modules, sum(sc) tot from (
      select id, module, round((100 * avg(p))::numeric)::int sc from grid group by id, module) g group by g.id
  ), agg as (
    select s.id, s.display_name, p.modules, p.tot,
      (select count(*) from grid g where g.id = s.id and g.p >= 0.85) mastered,
      (select max(last) from grid g where g.id = s.id) last
    from studs s join per p on p.id = s.id
  )
  select jsonb_build_object(
    'total', (select count(*) from studs),
    'rows', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', display_name, 'modules', modules, 'mastered', mastered,
               'last', floor(extract(epoch from last) * 1000)) order by tot, display_name)
             from (select * from agg order by tot, display_name offset off limit lim) z), '[]'::jsonb),
    'weak', coalesce((select jsonb_agg(jsonb_build_object('id', skill, 'low', low, 'of', ofn) order by low desc, skill) from (
               select k.skill, count(*) filter (where k.p < 0.5) low, count(*) ofn
               from public.ait_skill k join public.profiles pr on pr.id = k.student_id
               join public.ait_skills_meta sm on sm.id = k.skill and not sm.draft
               where pr.curator_id = me and k.n > 0 group by k.skill order by low desc, k.skill limit 5) w), '[]'::jsonb)
  ) into res;
  return res;
end $$;

-- Мұғалімге: тексеру кезегі (бірінші сенімділігі төмендері) және соңғы тексерілгендер
create or replace function public.ait_queue(lim int default 30) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if public.my_role() <> 'curator' then raise exception 'Тек мұғалім'; end if;
  return jsonb_build_object(
    'total', (select count(*) from public.ait_open o join public.profiles p on p.id = o.student_id
              where p.curator_id = auth.uid() and o.review_status = 'needs_review'),
    'rows', coalesce((select jsonb_agg(to_jsonb(x)) from (
              select o.id, o.task_id, o.text, o.scores, o.confidence, o.created_at, p.display_name as name,
                     o.revision_of, prev.text as prev_text, prev.scores as prev_scores, (o.result ->> 'copy')::numeric as copy
              from public.ait_open o join public.profiles p on p.id = o.student_id
              left join public.ait_open prev on prev.id = o.revision_of
              where p.curator_id = auth.uid() and o.review_status = 'needs_review'
              order by (o.confidence = 'low') desc, o.created_at limit least(greatest(lim, 1), 100)) x), '[]'::jsonb));
end $$;

create or replace function public.ait_reviewed(lim int default 500) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if public.my_role() not in ('curator', 'methodist') then raise exception 'Тек мұғалім немесе әдіскер'; end if;
  return coalesce((select jsonb_agg(to_jsonb(x)) from (
    select o.task_id, o.scores, o.teacher_scores, o.review_status
    from public.ait_open o join public.profiles p on p.id = o.student_id
    where o.review_status in ('confirmed', 'corrected')
      and (public.my_role() = 'methodist' or p.curator_id = auth.uid())
    order by o.reviewed_at desc nulls last limit least(greatest(lim, 1), 2000)) x), '[]'::jsonb);
end $$;

-- Әдіскерге: тапсырма банкінің сапасы, соңғы 180 күн бойынша (core.js taskStats-пен бірдей формула)
drop materialized view if exists public.ait_bank_stats;
create materialized view public.ait_bank_stats as
  with recent as (
    select student_id, task_id, correct from public.ait_attempts where created_at > now() - interval '180 days'
  ), acc as (
    select student_id, count(*) filter (where correct) ok, count(*) n from recent group by student_id
  )
  select r.task_id as id, count(*)::int as n,
         round(100.0 * avg(case when r.correct then 1 else 0 end))::int as p,
         -- core.js pearson сияқты: 3-тен аз жауапта ажырату есептелмейді
         case when count(*) >= 3 then
         round(corr(case when r.correct then 1 else 0 end,
                    case when a.n > 1 then (a.ok - case when r.correct then 1 else 0 end)::double precision / (a.n - 1) else 0.5 end)::numeric, 2)::double precision end as disc,
         now() as computed_at
  from recent r join acc a using (student_id) group by r.task_id;
create unique index if not exists ait_bank_stats_id on public.ait_bank_stats(id);
revoke all on public.ait_bank_stats from public, anon, authenticated;

create or replace function public.ait_bank(refresh boolean default false) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if public.my_role() <> 'methodist' then raise exception 'Тек әдіскер'; end if;
  if refresh then refresh materialized view concurrently public.ait_bank_stats; end if;
  return coalesce((select jsonb_agg(to_jsonb(s)) from public.ait_bank_stats s), '[]'::jsonb);
end $$;

revoke all on function public.ait_me() from public, anon;
revoke all on function public.ait_class(text, int, int) from public, anon;
revoke all on function public.ait_queue(int) from public, anon;
revoke all on function public.ait_reviewed(int) from public, anon;
revoke all on function public.ait_bank(boolean) from public, anon;
grant execute on function public.ait_me(), public.ait_class(text, int, int), public.ait_queue(int), public.ait_reviewed(int), public.ait_bank(boolean) to authenticated;

-- =====================================================================
-- 3-нұсқа: диагностика, апталық есеп, мұғалімге оқушы карточкасы
-- Қайта іске қосуға қауіпсіз.
-- =====================================================================

-- Бір оқушының күйі (ішкі функция: клиент тікелей шақыра алмайды)
create or replace function public.ait_state(sid uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'skills', coalesce((select jsonb_object_agg(skill, jsonb_build_object('p', p, 'n', n, 'ok', ok, 'step', step,
                 'last', floor(extract(epoch from last) * 1000), 'due', floor(extract(epoch from due) * 1000)))
               from public.ait_skill where student_id = sid), '{}'::jsonb),
    'seen', coalesce((select jsonb_object_agg(task_id, c) from (
               select task_id, count(*) c from public.ait_attempts where student_id = sid group by task_id
               union all
               select task_id, count(*) from public.ait_open where student_id = sid group by task_id) x), '{}'::jsonb),
    'days', coalesce((select jsonb_agg(d order by d) from (
               select distinct to_char(created_at at time zone 'UTC', 'YYYY-MM-DD') d from (
                 select created_at from public.ait_attempts where student_id = sid and created_at > now() - interval '120 days'
                 union all
                 select created_at from public.ait_open where student_id = sid and created_at > now() - interval '120 days') t) y), '[]'::jsonb),
    'opens', coalesce((select jsonb_agg(to_jsonb(o) - 'text' order by o.created_at) from (
               select * from public.ait_open where student_id = sid order by created_at desc limit 30) o), '[]'::jsonb),
    -- диагностика жауаптары (dA.*, dB.*): соңғы 200
    'diag', coalesce((select jsonb_agg(jsonb_build_object('task_id', task_id, 'skill', skill, 'correct', correct,
                 'created_at', created_at) order by created_at) from (
               select task_id, skill, correct, created_at from public.ait_attempts
               where student_id = sid and task_id ~ '^d[AB]\.' order by created_at desc limit 200) d), '[]'::jsonb),
    -- соңғы 7 күн: жаттығудағы жабық жауаптар саны мен дұрысы (диагностикасыз)
    'week', (select jsonb_build_object('n', count(*), 'ok', count(*) filter (where correct))
             from public.ait_attempts where student_id = sid and created_at > now() - interval '7 days' and task_id !~ '^d[AB]\.')
  )
$$;
revoke all on function public.ait_state(uuid) from public, anon, authenticated;

create or replace function public.ait_me() returns jsonb language sql stable security definer set search_path = public as $$
  select public.ait_state(auth.uid())
$$;

-- Мұғалімге: өз оқушысының карточкасы
create or replace function public.ait_student(sid uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare nm text;
begin
  if public.my_role() <> 'curator' then raise exception 'Тек мұғалім'; end if;
  select display_name into nm from public.profiles where id = sid and curator_id = auth.uid();
  if not found then raise exception 'Оқушы табылмады'; end if;
  return public.ait_state(sid) || jsonb_build_object('name', nm);
end $$;

revoke all on function public.ait_me() from public, anon;
revoke all on function public.ait_student(uuid) from public, anon;
grant execute on function public.ait_me(), public.ait_student(uuid) to authenticated;

-- =====================================================================
-- 4-нұсқа: мұғалімнің тапсырмасы және қателермен жұмыс
-- Қайта іске қосуға қауіпсіз.
-- =====================================================================
create table if not exists public.ait_assign (
  id uuid primary key default gen_random_uuid(),
  curator_id uuid not null references public.profiles(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 120),
  skills text[] not null check (cardinality(skills) between 1 and 8),
  due date not null,
  created_at timestamptz not null default now()
);
create index if not exists ait_assign_curator on public.ait_assign(curator_id, due desc);
-- 9-нұсқа: тапсырманы бір оқушыға беруге болады (student_id бос болса, бүкіл сыныпқа)
alter table public.ait_assign add column if not exists student_id uuid references public.profiles(id) on delete cascade;
alter table public.ait_assign enable row level security;

drop policy if exists ait_assign_read on public.ait_assign;
create policy ait_assign_read on public.ait_assign for select using (
  curator_id = (select auth.uid())
  or (curator_id = (select p.curator_id from public.profiles p where p.id = (select auth.uid()))
      and (student_id is null or student_id = (select auth.uid()))));
drop policy if exists ait_assign_insert on public.ait_assign;
create policy ait_assign_insert on public.ait_assign for insert with check (
  curator_id = (select auth.uid()) and public.my_role() = 'curator'
  and skills <@ (select array_agg(id) from public.ait_skills_meta)
  and (student_id is null or student_id in (select id from public.profiles where curator_id = (select auth.uid()) and role = 'student')));
drop policy if exists ait_assign_delete on public.ait_assign;
create policy ait_assign_delete on public.ait_assign for delete using (curator_id = (select auth.uid()));
revoke update on public.ait_assign from authenticated, anon;

-- Бір оқушының бір тапсырма бойынша прогресі: әр дағдыға тапсырма берілгеннен кейінгі жаттығу жауаптары
create or replace function public.ait_assign_counts(sid uuid, a public.ait_assign) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(s, c), '{}'::jsonb) from (
    select s, (select count(*) from public.ait_attempts t where t.student_id = sid and t.skill = s
               and t.created_at >= a.created_at and t.task_id !~ '^d[AB]\.') c
    from unnest(a.skills) s) x
$$;
revoke all on function public.ait_assign_counts(uuid, public.ait_assign) from public, anon, authenticated;

-- Оқушы күйіне: белсенді тапсырмалар (мерзімі өткеніне 7 күннен аспаған) және соңғы жауабы қате тапсырмалар
create or replace function public.ait_state2(sid uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select public.ait_state(sid) || jsonb_build_object(
    'assign', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'title', a.title, 'skills', to_jsonb(a.skills), 'due', a.due,
                 'created_at', a.created_at, 'counts', public.ait_assign_counts(sid, a)) order by a.due)
               from public.ait_assign a join public.profiles p on p.id = sid and a.curator_id = p.curator_id
               where a.due >= current_date - 7 and (a.student_id is null or a.student_id = sid)), '[]'::jsonb),
    'wrong', coalesce((select jsonb_agg(task_id order by created_at desc) from (
               select * from (select distinct on (task_id) task_id, correct, created_at from public.ait_attempts
                              where student_id = sid and task_id !~ '^d[AB]\.' order by task_id, created_at desc) last
               where not correct order by created_at desc limit 30) w), '[]'::jsonb))
$$;
revoke all on function public.ait_state2(uuid) from public, anon, authenticated;

create or replace function public.ait_me() returns jsonb language sql stable security definer set search_path = public as $$
  select public.ait_state2(auth.uid())
$$;

-- Мұғалімге: тапсырма бойынша сынып прогресі
create or replace function public.ait_assign_progress(aid uuid, lim int default 500) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare a public.ait_assign;
begin
  if public.my_role() <> 'curator' then raise exception 'Тек мұғалім'; end if;
  select * into a from public.ait_assign where id = aid and curator_id = auth.uid();
  if not found then raise exception 'Тапсырма табылмады'; end if;
  return (select jsonb_build_object('total', count(*), 'rows', coalesce(jsonb_agg(r order by r->>'name'), '[]'::jsonb)) from (
    select jsonb_build_object('id', p.id, 'name', p.display_name, 'counts', public.ait_assign_counts(p.id, a)) r
    from public.profiles p where p.curator_id = auth.uid() and p.role = 'student' and (a.student_id is null or p.id = a.student_id)
    order by p.display_name limit least(greatest(lim, 1), 2000)) x);
end $$;
revoke all on function public.ait_assign_progress(uuid, int) from public, anon;
grant execute on function public.ait_me(), public.ait_assign_progress(uuid, int) to authenticated;

-- =====================================================================
-- 5-нұсқа: сынақ тест (AIT форматына жақын, уақытпен)
-- Тапсырма жауаптары ait_attempts-қа әдеттегідей түседі; мұнда тек тест нәтижесі сақталады.
-- =====================================================================
create table if not exists public.ait_mock (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.profiles(id) on delete cascade,
  n int not null check (n between 1 and 100),
  ok int not null check (ok between 0 and 100),
  seconds int not null check (seconds between 0 and 14400),
  modules jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  check (ok <= n)
);
create index if not exists ait_mock_student on public.ait_mock(student_id, created_at desc);
alter table public.ait_mock enable row level security;
drop policy if exists ait_mock_read on public.ait_mock;
create policy ait_mock_read on public.ait_mock for select using (
  student_id = (select auth.uid())
  or student_id in (select id from public.profiles where curator_id = (select auth.uid())));
drop policy if exists ait_mock_insert on public.ait_mock;
create policy ait_mock_insert on public.ait_mock for insert with check (student_id = (select auth.uid()) and public.my_role() = 'student');
revoke update, delete on public.ait_mock from authenticated, anon;

create or replace function public.ait_state3(sid uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select public.ait_state2(sid) || jsonb_build_object(
    'mocks', coalesce((select jsonb_agg(jsonb_build_object('n', n, 'ok', ok, 'seconds', seconds, 'modules', modules, 'created_at', created_at) order by created_at)
               from (select * from public.ait_mock where student_id = sid order by created_at desc limit 20) m), '[]'::jsonb))
$$;
revoke all on function public.ait_state3(uuid) from public, anon, authenticated;

create or replace function public.ait_me() returns jsonb language sql stable security definer set search_path = public as $$
  select public.ait_state3(auth.uid())
$$;

create or replace function public.ait_student(sid uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare nm text;
begin
  if public.my_role() <> 'curator' then raise exception 'Тек мұғалім'; end if;
  select display_name into nm from public.profiles where id = sid and curator_id = auth.uid();
  if not found then raise exception 'Оқушы табылмады'; end if;
  return public.ait_state3(sid) || jsonb_build_object('name', nm);
end $$;
grant execute on function public.ait_me(), public.ait_student(uuid) to authenticated;

-- =====================================================================
-- 6-нұсқа: доработка (ait_open.revision_of жоғарыда) және сыныптың өсімі
-- Қайта іске қосуға қауіпсіз.
-- =====================================================================
-- Мұғалімге: сынып бойынша кіріс (A) → бақылау (B) диагностикасы және алғашқы → соңғы сынақ тест, модуль бойынша орташа.
-- A: әр тапсырманың алғашқы жауабы, B: әр тапсырманың соңғы жауабы; форманы толық тапсырғандар ғана (na, nb — форма өлшемі).
-- core.js classGrowth-пен бірдей.
-- Ішкі функция: бір мұғалімнің сыныбы бойынша (ait_class_growth және ait_school шақырады, тікелей шақыруға болмайды)
create or replace function public.ait_growth_of(me uuid, na int, nb int) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  return (
  with studs as (select id from public.profiles where curator_id = me and role = 'student'),
  d as (
    select a.student_id, a.task_id, split_part(a.skill, '.', 1) m, a.correct,
           substr(a.task_id, 2, 1) f,
           row_number() over (partition by a.student_id, a.task_id order by a.created_at, a.id) first_rn,
           row_number() over (partition by a.student_id, a.task_id order by a.created_at desc, a.id desc) last_rn
    from public.ait_attempts a join studs s on s.id = a.student_id where a.task_id ~ '^d[AB]\.'),
  da as (select * from d where f = 'A' and first_rn = 1),
  db as (select * from d where f = 'B' and last_rn = 1),
  ok as (select student_id from da group by 1 having count(*) >= na
         intersect select student_id from db group by 1 having count(*) >= nb),
  ds as (select x.student_id, x.m, avg(case when x.correct then 100.0 else 0 end) bv, null::numeric av from da x join ok using (student_id) group by 1, 2
         union all
         select x.student_id, x.m, null, avg(case when x.correct then 100.0 else 0 end) from db x join ok using (student_id) group by 1, 2),
  mk as (
    select m.*, row_number() over (partition by m.student_id order by m.created_at, m.id) rn,
           count(*) over (partition by m.student_id) cnt
    from public.ait_mock m join studs s on s.id = m.student_id),
  mpair as (select f.student_id, f.modules fm, l.modules lm, 100.0 * f.ok / f.n fs, 100.0 * l.ok / l.n ls
            from mk f join mk l on l.student_id = f.student_id and l.rn = l.cnt where f.rn = 1 and f.cnt >= 2),
  diag as (
    select (select count(*) from ok) n,
      (select round(avg(p))::int from (select avg(case when correct then 100.0 else 0 end) p from da join ok using (student_id) group by student_id) q) b,
      (select round(avg(p))::int from (select avg(case when correct then 100.0 else 0 end) p from db join ok using (student_id) group by student_id) q) a,
      (select jsonb_object_agg(m, jsonb_build_object('before', round(b1)::int, 'after', round(a1)::int)) from (
         select m, avg(bv) b1, avg(av) a1 from ds group by m having avg(bv) is not null and avg(av) is not null) z) mods),
  mock as (
    select count(*) n, round(avg(fs))::int b, round(avg(ls))::int a,
      (select jsonb_object_agg(k, jsonb_build_object('before', round(bv)::int, 'after', round(av)::int)) from (
         select k, avg((fm ->> k)::numeric) bv, avg((lm ->> k)::numeric) av
         from mpair, jsonb_object_keys(mpair.fm) k where lm ? k group by k) z) mods
    from mpair)
  select jsonb_strip_nulls(jsonb_build_object(
    'diag', (select case when n > 0 then jsonb_build_object('n', n, 'before', b, 'after', a, 'modules', coalesce(mods, '{}'::jsonb)) end from diag),
    'mock', (select case when n > 0 then jsonb_build_object('n', n, 'before', b, 'after', a, 'modules', coalesce(mods, '{}'::jsonb)) end from mock))));
end $$;
revoke all on function public.ait_growth_of(uuid, int, int) from public, anon, authenticated;
create or replace function public.ait_class_growth(na int default 20, nb int default 20) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if public.my_role() <> 'curator' then raise exception 'Тек мұғалім'; end if;
  return public.ait_growth_of(auth.uid(), na, nb);
end $$;
revoke all on function public.ait_class_growth(int, int) from public, anon;
grant execute on function public.ait_class_growth(int, int) to authenticated;

-- =====================================================================
-- 7-нұсқа: әдіскердің мектеп есебі және ата-ананың беті
-- Қайта іске қосуға қауіпсіз.
-- =====================================================================
-- Әдіскерге: әр мұғалімнің сыныбы — оқушы саны, 7 күнде белсенділер, модуль бойынша орташа, меңгерілген дағды, өсім;
-- мектеп бойынша ең әлсіз дағдылар. core.js schoolView-мен бірдей.
create or replace function public.ait_school(na int default 20, nb int default 20) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if public.my_role() <> 'methodist' then raise exception 'Тек әдіскер'; end if;
  return (
  with cur as (select id, display_name from public.profiles where role = 'curator'),
  studs as (select p.id, p.curator_id from public.profiles p join cur c on c.id = p.curator_id where p.role = 'student'),
  grid as (
    select s.id, s.curator_id, m.module, coalesce(k.p, 0.2) p, k.last
    from studs s cross join public.ait_skills_meta m
    left join public.ait_skill k on k.student_id = s.id and k.skill = m.id),
  per as (select id, curator_id, module, avg(p) sc from grid where module <> 'cr' group by 1, 2, 3),
  st as (select id, curator_id, (select count(*) from grid g where g.id = s.id and g.p >= 0.85) mastered,
                (select max(last) from grid g where g.id = s.id) last
         from studs s),
  rows as (
    select c.id, c.display_name name,
      (select count(*) from st where st.curator_id = c.id) n,
      (select count(*) from st where st.curator_id = c.id and st.last >= now() - interval '7 days') active,
      (select round(avg(mastered), 1) from st where st.curator_id = c.id) mastered,
      (select jsonb_object_agg(module, v) from (select module, round((100 * avg(sc))::numeric)::int v from per where per.curator_id = c.id group by module) z) modules,
      public.ait_growth_of(c.id, na, nb) growth
    from cur c)
  select jsonb_build_object(
    'rows', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'n', n, 'active', active, 'mastered', coalesce(mastered, 0),
                       'modules', coalesce(modules, '{}'::jsonb), 'growth', growth) order by name) from rows where n > 0), '[]'::jsonb),
    'students', (select count(*) from studs),
    'active', (select count(*) from st where last >= now() - interval '7 days'),
    'weak', coalesce((select jsonb_agg(jsonb_build_object('id', skill, 'low', low, 'of', ofn) order by low desc, skill) from (
               select k.skill, count(*) filter (where k.p < 0.5) low, count(*) ofn
               from public.ait_skill k join studs s on s.id = k.student_id
               join public.ait_skills_meta sm on sm.id = k.skill and not sm.draft
               where k.n > 0 group by k.skill order by low desc, k.skill limit 5) w), '[]'::jsonb)));
end $$;
revoke all on function public.ait_school(int, int) from public, anon;
grant execute on function public.ait_school(int, int) to authenticated;

-- Ата-анаға: байланысқан балалары (schema.sql: parent_links, link_parent) және бір баланың күйі
create or replace function public.ait_children() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.display_name) order by p.display_name), '[]'::jsonb)
  from public.parent_links l join public.profiles p on p.id = l.student_id where l.parent_id = auth.uid()
$$;
create or replace function public.ait_child(sid uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare nm text;
begin
  if public.my_role() <> 'parent' or not public.is_my_child(sid) then raise exception 'Бала табылмады'; end if;
  select display_name into nm from public.profiles where id = sid;
  return public.ait_state3(sid) || jsonb_build_object('name', nm);
end $$;
revoke all on function public.ait_children(), public.ait_child(uuid) from public, anon;
grant execute on function public.ait_children(), public.ait_child(uuid) to authenticated;

-- =====================================================================
-- 8-нұсқа: «бүгін кімге жазу керек» тізімі (мұғалім)
-- Қайта іске қосуға қауіпсіз. core.js attention-пен бірдей.
-- =====================================================================
-- Себептер: idle — 4 күн және одан көп жаттықпаған (days = null: әлі бастамаған);
-- assign — мерзімі бүгін–2 күн ішіндегі аяқталмаған тапсырма (ең жақыны);
-- stuck — кемінде 4 жауаптан кейін дағды 30%-дан төмен (ең әлсізі, әзірлеудегі модульсіз).
-- Реті: ұпай = idle 100 + күн, assign 50, stuck 10; кейін аты бойынша.
create or replace function public.ait_attention(lim int default 7) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if public.my_role() <> 'curator' then raise exception 'Тек мұғалім'; end if;
  return (
  with studs as (select id, display_name from public.profiles where curator_id = me and role = 'student'),
  lastk as (select s.id, max(k.last) last from studs s left join public.ait_skill k on k.student_id = s.id group by s.id),
  idle as (select id, case when last is null then null else floor(extract(epoch from (now() - last)) / 86400)::int end days
           from lastk where last is null or last < now() - interval '4 days'),
  stuck as (select distinct on (k.student_id) k.student_id id, k.skill, k.p
            from public.ait_skill k join studs s on s.id = k.student_id
            join public.ait_skills_meta m on m.id = k.skill and not m.draft
            where k.n >= 4 and k.p < 0.3 order by k.student_id, k.p, k.skill),
  asg as (select * from public.ait_assign a where a.curator_id = me and a.due between current_date and current_date + 2),
  prog as (select s.id, a.id aid, a.title, a.due, a.skills, public.ait_assign_counts(s.id, a) c from studs s join asg a on a.student_id is null or a.student_id = s.id),
  pend as (select id, aid, title, due,
                  (select sum(least(3, coalesce((c ->> x)::int, 0))) from unnest(skills) x)::int done, 3 * cardinality(skills) need
           from prog),
  pend2 as (select distinct on (id) * from pend where done < need order by id, due, title),
  flag as (
    select s.id, s.display_name name,
      (case when i.id is not null then 100 + coalesce(i.days, 0) else 0 end) + (case when p.id is not null then 50 else 0 end) + (case when k.id is not null then 10 else 0 end) score,
      (select jsonb_agg(x order by o) from (values
        (1, case when i.id is not null then jsonb_build_object('kind', 'idle', 'days', i.days) end),
        (2, case when p.id is not null then jsonb_build_object('kind', 'assign', 'id', p.aid, 'title', p.title, 'due', p.due, 'done', p.done, 'need', p.need) end),
        (3, case when k.id is not null then jsonb_build_object('kind', 'stuck', 'skill', k.skill, 'p', round(k.p::numeric, 2)) end)) v(o, x)
        where x is not null) reasons
    from studs s left join idle i on i.id = s.id left join pend2 p on p.id = s.id left join stuck k on k.id = s.id
    where i.id is not null or p.id is not null or k.id is not null)
  select jsonb_build_object('total', (select count(*) from flag),
    'rows', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'reasons', reasons) order by score desc, name)
                      from (select * from flag order by score desc, name limit least(greatest(lim, 1), 50)) z), '[]'::jsonb)));
end $$;
revoke all on function public.ait_attention(int) from public, anon;
grant execute on function public.ait_attention(int) to authenticated;

-- =====================================================================
-- 10-нұсқа: қатенің шынымен түзелгенін тексеру (core.js fixChecks, fixSummary-мен бірдей)
-- Қайта іске қосуға қауіпсіз. Жаңа кесте жоқ: бәрі ait_attempts-тен есептеледі.
-- =====================================================================
-- Қате кеткен дағды бойынша тексеріс ашылады (t0). 3-күні сол тапсырманы қайталау, 7-күннен бастап
-- қате кеткен тапсырмалардан басқа екі тапсырма: екеуі де дұрыс болса — fixed, біреуі қате болса — again
-- және сол қатеден жаңа тексеріс. Тексеріс аптасындағы қателер сол тексеріске қосылады. Уақыт — эпоха мс.
create or replace function public.ait_fix_checks(sid uuid, at timestamptz default now()) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  r record; st jsonb := '{}'::jsonb; closed jsonb := '[]'::jsonb; c jsonb; t0 bigint;
  d constant bigint := 86400000; nowms bigint := (extract(epoch from at) * 1000)::bigint;
begin
  for r in select a.task_id, a.skill, a.correct, (extract(epoch from a.created_at) * 1000)::bigint t
           from public.ait_attempts a where a.student_id = sid and a.task_id !~ '^d[AB]\.' order by a.created_at, a.id loop
    c := st -> r.skill;
    if c is null then
      if not r.correct then
        st := st || jsonb_build_object(r.skill, jsonb_build_object('t0', r.t, 'task', r.task_id, 'err', jsonb_build_array(r.task_id), 'practiced', null, 'done', 0));
      end if;
      continue;
    end if;
    t0 := (c ->> 't0')::bigint;
    if r.t < t0 + 7 * d then
      if not r.correct and not ((c -> 'err') ? r.task_id) then c := jsonb_set(c, '{err}', (c -> 'err') || to_jsonb(r.task_id)); end if;
      if jsonb_typeof(c -> 'practiced') = 'null' and r.t >= t0 + 3 * d then c := jsonb_set(c, '{practiced}', to_jsonb(r.t)); end if;
      st := jsonb_set(st, array[r.skill], c);
      continue;
    end if;
    if (c -> 'err') ? r.task_id then continue; end if;
    if not r.correct then
      closed := closed || jsonb_build_array(jsonb_build_object('skill', r.skill, 't0', t0, 'at', r.t, 'status', 'again'));
      st := jsonb_set(st, array[r.skill], jsonb_build_object('t0', r.t, 'task', r.task_id, 'err', jsonb_build_array(r.task_id), 'practiced', null, 'done', 0));
      continue;
    end if;
    if (c ->> 'done')::int + 1 >= 2 then
      closed := closed || jsonb_build_array(jsonb_build_object('skill', r.skill, 't0', t0, 'at', r.t, 'status', 'fixed'));
      st := st - r.skill;
    else
      st := jsonb_set(st, array[r.skill], jsonb_set(c, '{done}', to_jsonb((c ->> 'done')::int + 1)));
    end if;
  end loop;
  return jsonb_build_object(
    'open', coalesce((select jsonb_agg(jsonb_build_object('skill', k, 't0', (v ->> 't0')::bigint, 'task', v ->> 'task', 'err', v -> 'err',
        'practiced', jsonb_typeof(v -> 'practiced') <> 'null', 'done', (v ->> 'done')::int,
        'stage', case when nowms >= (v ->> 't0')::bigint + 7 * d then 'check'
                      when nowms < (v ->> 't0')::bigint + 3 * d then 'wait'
                      when jsonb_typeof(v -> 'practiced') <> 'null' then 'week' else 'practice' end)
        order by (v ->> 't0')::bigint, k) from jsonb_each(st) e(k, v)), '[]'::jsonb),
    'closed', closed);
end $$;
revoke all on function public.ait_fix_checks(uuid, timestamptz) from public, anon, authenticated;

create or replace function public.ait_me() returns jsonb language sql stable security definer set search_path = public as $$
  select public.ait_state3(auth.uid()) || jsonb_build_object('fix', public.ait_fix_checks(auth.uid()))
$$;
revoke all on function public.ait_me() from public, anon;
grant execute on function public.ait_me() to authenticated;

create or replace function public.ait_fixes(lim int default 7) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if public.my_role() <> 'curator' then raise exception 'Тек мұғалім'; end if;
  return (
  with studs as (select id, display_name name, public.ait_fix_checks(id) f from public.profiles where curator_id = me and role = 'student'),
  cl as (select s.id, s.name, x from studs s, jsonb_array_elements(s.f -> 'closed') x),
  op as (select s.id, x from studs s, jsonb_array_elements(s.f -> 'open') x),
  lastc as (select distinct on (id, x ->> 'skill') id, name, x ->> 'skill' skill, x ->> 'status' status, (x ->> 'at')::bigint at
            from cl order by id, x ->> 'skill', (x ->> 'at')::bigint desc),
  rows as (select * from lastc where status = 'again')
  select jsonb_build_object(
    'fixed', (select count(*) from cl where x ->> 'status' = 'fixed'),
    'again', (select count(*) from cl where x ->> 'status' = 'again'),
    'open', (select count(*) from op),
    'due', (select count(*) from op where x ->> 'stage' = 'check'),
    'total', (select count(*) from rows),
    'rows', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'skill', skill, 'at', at) order by at desc, name, skill)
                      from (select * from rows order by at desc, name, skill limit least(greatest(lim, 1), 50)) z), '[]'::jsonb)));
end $$;
revoke all on function public.ait_fixes(int) from public, anon;
grant execute on function public.ait_fixes(int) to authenticated;

-- =====================================================================
-- 11-нұсқа: мұғалімнің оқушы карточкасы мен ата-ана бетінде қатені тексеру нәтижесі (fix)
-- Қайта іске қосуға қауіпсіз.
-- =====================================================================
create or replace function public.ait_student(sid uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare nm text;
begin
  if public.my_role() <> 'curator' then raise exception 'Тек мұғалім'; end if;
  select display_name into nm from public.profiles where id = sid and curator_id = auth.uid();
  if not found then raise exception 'Оқушы табылмады'; end if;
  return public.ait_state3(sid) || jsonb_build_object('name', nm, 'fix', public.ait_fix_checks(sid));
end $$;
create or replace function public.ait_child(sid uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare nm text;
begin
  if public.my_role() <> 'parent' or not public.is_my_child(sid) then raise exception 'Бала табылмады'; end if;
  select display_name into nm from public.profiles where id = sid;
  return public.ait_state3(sid) || jsonb_build_object('name', nm, 'fix', public.ait_fix_checks(sid));
end $$;
revoke all on function public.ait_student(uuid), public.ait_child(uuid) from public, anon;
grant execute on function public.ait_student(uuid), public.ait_child(uuid) to authenticated;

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

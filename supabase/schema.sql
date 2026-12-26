-- Қате картасы: Supabase схемасы. Supabase SQL Editor-да бір рет іске қосыңыз.
-- Қайта іске қосуға болады (if not exists / or replace).

create extension if not exists pgcrypto;

-- Профиль: әр пайдаланушының рөлі
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  role text not null default 'student' check (role in ('student','curator','parent','methodist')),
  display_name text not null default '',
  curator_id uuid references public.profiles(id) on delete set null,
  join_code text unique,          -- куратордың коды: оқушы осымен қосылады
  parent_code text unique,        -- оқушының коды: ата-ана осымен байланысады
  created_at timestamptz not null default now()
);

create table if not exists public.parent_links (
  parent_id uuid references public.profiles(id) on delete cascade,
  student_id uuid references public.profiles(id) on delete cascade,
  primary key (parent_id, student_id)
);

-- Тексеру: тек серверлік функция (service role) жазады
create table if not exists public.checks (
  id bigint generated always as identity primary key,
  student_id uuid not null references public.profiles(id) on delete cascade,
  subject text not null,
  task text,
  answer_key text,
  steps jsonb not null default '[]',
  first_error int,
  error_type text,
  skill text,
  explanation text,
  hint text,
  practice jsonb not null default '[]',
  confidence text,
  image_path text,
  model text,
  input_tokens int,
  output_tokens int,
  created_at timestamptz not null default now()
);
create index if not exists checks_student_time on public.checks(student_id, created_at desc);

-- Тіркелгенде профиль автоматты жасалады (рөл: student/curator/parent ғана; methodist-ті әкімші қояды)
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare r text := coalesce(new.raw_user_meta_data->>'role', 'student');
begin
  if r not in ('student','curator','parent') then r := 'student'; end if;
  insert into public.profiles(id, role, display_name, join_code, parent_code)
  values (new.id, r, left(coalesce(new.raw_user_meta_data->>'display_name', ''), 60),
          case when r = 'curator' then upper(substr(encode(gen_random_bytes(4),'hex'),1,6)) end,
          case when r = 'student' then upper(substr(encode(gen_random_bytes(4),'hex'),1,6)) end)
  on conflict (id) do nothing;
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Рөлді тексеретін көмекші функциялар
create or replace function public.my_role() returns text language sql stable security definer set search_path = public as
$$ select role from public.profiles where id = auth.uid() $$;

create or replace function public.my_curator_id() returns uuid language sql stable security definer set search_path = public as
$$ select curator_id from public.profiles where id = auth.uid() $$;

create or replace function public.is_my_student(sid uuid) returns boolean language sql stable security definer set search_path = public as
$$ select exists(select 1 from public.profiles where id = sid and curator_id = auth.uid()) $$;

create or replace function public.is_my_child(sid uuid) returns boolean language sql stable security definer set search_path = public as
$$ select exists(select 1 from public.parent_links where student_id = sid and parent_id = auth.uid()) $$;

-- Оқушы куратор кодымен қосылады
create or replace function public.join_curator(code text) returns text
language plpgsql security definer set search_path = public as $$
declare cid uuid;
begin
  if public.my_role() <> 'student' then raise exception 'Тек оқушы қосыла алады'; end if;
  select id into cid from public.profiles where role = 'curator' and join_code = upper(trim(code));
  if cid is null then raise exception 'Код табылмады'; end if;
  update public.profiles set curator_id = cid where id = auth.uid();
  return (select display_name from public.profiles where id = cid);
end $$;

-- Ата-ана оқушы кодымен байланысады
create or replace function public.link_parent(code text) returns text
language plpgsql security definer set search_path = public as $$
declare sid uuid;
begin
  if public.my_role() <> 'parent' then raise exception 'Тек ата-ана байланыса алады'; end if;
  select id into sid from public.profiles where role = 'student' and parent_code = upper(trim(code));
  if sid is null then raise exception 'Код табылмады'; end if;
  insert into public.parent_links(parent_id, student_id) values (auth.uid(), sid) on conflict do nothing;
  return (select display_name from public.profiles where id = sid);
end $$;

-- RLS
alter table public.profiles enable row level security;
alter table public.parent_links enable row level security;
alter table public.checks enable row level security;

drop policy if exists profiles_read on public.profiles;
create policy profiles_read on public.profiles for select using (
  id = auth.uid() or curator_id = auth.uid() or public.is_my_child(id)
  or id = public.my_curator_id()
  or public.my_role() = 'methodist'
);
drop policy if exists profiles_update_name on public.profiles;
create policy profiles_update_name on public.profiles for update using (id = auth.uid()) with check (id = auth.uid());
-- Пайдаланушы тек атын өзгерте алады
revoke update on public.profiles from authenticated;
grant update (display_name) on public.profiles to authenticated;

drop policy if exists links_read on public.parent_links;
create policy links_read on public.parent_links for select using (parent_id = auth.uid() or student_id = auth.uid());

drop policy if exists checks_read on public.checks;
create policy checks_read on public.checks for select using (
  student_id = auth.uid() or public.is_my_student(student_id) or public.is_my_child(student_id) or public.my_role() = 'methodist'
);
-- checks кестесіне клиент жаза алмайды: insert/update/delete саясаты жоқ.

-- Фото сақтау (жабық)
insert into storage.buckets (id, name, public) values ('solutions', 'solutions', false) on conflict (id) do nothing;
drop policy if exists solutions_read on storage.objects;
create policy solutions_read on storage.objects for select using (
  bucket_id = 'solutions' and (
    (storage.foldername(name))[1] = auth.uid()::text
    or public.is_my_student(((storage.foldername(name))[1])::uuid)
  )
);

-- ===================== 2-нұсқа: қате дәптері және куратор тексеруі =====================
alter table public.checks add column if not exists next_review_at timestamptz;
alter table public.checks add column if not exists review_step int not null default 0;
alter table public.checks add column if not exists mastered boolean not null default false;
alter table public.checks add column if not exists review_status text not null default 'auto';
alter table public.checks add column if not exists reviewed_by uuid references public.profiles(id) on delete set null;
alter table public.checks add column if not exists reviewed_at timestamptz;
alter table public.checks add column if not exists corrected_first_error int;
alter table public.checks add column if not exists corrected_skill text;
alter table public.checks add column if not exists corrected_error_type text;
alter table public.checks add column if not exists review_note text;
do $$ begin
  alter table public.checks add constraint checks_review_status check (review_status in ('auto','needs_review','confirmed','corrected'));
exception when duplicate_object then null; end $$;
create index if not exists checks_due on public.checks(student_id, next_review_at) where mastered = false;
create index if not exists checks_review on public.checks(review_status) where review_status = 'needs_review';

-- Қатесі бар шешім ертеңге қайталауға қойылады
create or replace function public.schedule_first_review() returns trigger language plpgsql as $$
begin
  if new.first_error is not null and new.next_review_at is null then
    new.next_review_at := now() + interval '1 day';
  end if;
  return new;
end $$;
drop trigger if exists checks_schedule on public.checks;
create trigger checks_schedule before insert on public.checks for each row execute function public.schedule_first_review();

-- Оқушы қайталау нәтижесін жазады: 1 → 3 → 7 күн, үш рет шешсе меңгерілді
create or replace function public.record_retry(check_id bigint, solved boolean) returns void
language plpgsql security definer set search_path = public as $$
declare st int; steps int[] := array[1,3,7];
begin
  select review_step into st from public.checks where id = check_id and student_id = auth.uid() and first_error is not null;
  if not found then raise exception 'Табылмады'; end if;
  if not solved then
    update public.checks set review_step = 0, next_review_at = now() + interval '1 day' where id = check_id;
  elsif st + 1 >= array_length(steps, 1) then
    update public.checks set review_step = st + 1, mastered = true, next_review_at = null where id = check_id;
  else
    update public.checks set review_step = st + 1, next_review_at = now() + make_interval(days => steps[st + 2]) where id = check_id;
  end if;
end $$;

-- Куратор AI нәтижесін растайды немесе түзетеді
create or replace function public.review_check(check_id bigint, ok boolean, fe int default null, sk text default null, et text default null, note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare sid uuid;
begin
  select student_id into sid from public.checks where id = check_id;
  if sid is null or not public.is_my_student(sid) then raise exception 'Бұл сіздің оқушыңыз емес'; end if;
  update public.checks set
    review_status = case when ok then 'confirmed' else 'corrected' end,
    reviewed_by = auth.uid(), reviewed_at = now(),
    corrected_first_error = case when ok then null else fe end,
    corrected_skill = case when ok then null else sk end,
    corrected_error_type = case when ok then null else et end,
    review_note = left(note, 500)
  where id = check_id;
end $$;

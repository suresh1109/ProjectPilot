-- =====================================================================
-- AI Academic Project Mentor : database schema (Supabase / Postgres)
-- Run this whole file once in: Supabase Dashboard -> SQL Editor -> New query
-- =====================================================================

create extension if not exists "pgcrypto";

-- ---------------------------------------------------------------------
-- TABLES
-- ---------------------------------------------------------------------

create table if not exists public.profiles (
  id             uuid primary key references auth.users(id) on delete cascade,
  full_name      text not null default '',
  role           text not null default 'student' check (role in ('student', 'faculty')),
  branch         text,
  year           int,
  skill_level    text check (skill_level in ('beginner', 'intermediate', 'advanced')),
  skills         jsonb not null default '{}'::jsonb,   -- {"React": 4, "Python": 2, ...}
  hours_per_week int  not null default 5,
  team_size      int  not null default 1,
  created_at     timestamptz not null default now()
);

create table if not exists public.projects (
  id             uuid primary key default gen_random_uuid(),
  student_id     uuid not null references public.profiles(id) on delete cascade,
  idea_text      text not null,
  title          text,
  status         text not null default 'planning' check (status in ('planning', 'active', 'completed')),
  current_stage  text not null default 'submitted',
  duration_weeks int  not null default 8 check (duration_weeks between 1 and 52),
  health         jsonb,                                -- {status, summary, flags[]}
  created_at     timestamptz not null default now()
);

create table if not exists public.blueprints (
  id          uuid primary key default gen_random_uuid(),
  project_id  uuid not null unique references public.projects(id) on delete cascade,
  feasibility jsonb,
  scope       jsonb,
  tech_stack  jsonb,
  milestones  jsonb,
  risks       jsonb,
  version     int not null default 1,
  updated_at  timestamptz not null default now()
);

create table if not exists public.progress_updates (
  id             uuid primary key default gen_random_uuid(),
  project_id     uuid not null references public.projects(id) on delete cascade,
  week           int  not null check (week >= 0),
  summary        text not null default '',
  completion_pct int  not null default 0 check (completion_pct between 0 and 100),
  blockers       jsonb not null default '[]'::jsonb,
  created_at     timestamptz not null default now()
);

create table if not exists public.chat_messages (
  id         uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  role       text not null check (role in ('user', 'assistant')),
  content    text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.documents (
  id         uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  type       text not null check (type in ('synopsis', 'methodology', 'progress_report')),
  content    text not null,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- INDEXES
-- ---------------------------------------------------------------------

create index if not exists idx_projects_student    on public.projects(student_id);
create index if not exists idx_progress_project    on public.progress_updates(project_id, created_at desc);
create index if not exists idx_chat_project        on public.chat_messages(project_id, created_at);
create index if not exists idx_documents_project   on public.documents(project_id, created_at desc);

-- ---------------------------------------------------------------------
-- HELPER FUNCTIONS (SECURITY DEFINER avoids recursive RLS lookups)
-- ---------------------------------------------------------------------

create or replace function public.is_faculty()
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'faculty'
  );
$$;

create or replace function public.owns_project(pid uuid)
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  select exists (
    select 1 from public.projects
    where id = pid and student_id = auth.uid()
  );
$$;

-- ---------------------------------------------------------------------
-- TRIGGERS
-- ---------------------------------------------------------------------

-- Create a profile row automatically when a user signs up.
-- Role and name come from the metadata sent by the signup form.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, full_name, role)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'full_name', ''),
    case when new.raw_user_meta_data ->> 'role' = 'faculty' then 'faculty' else 'student' end
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Keep blueprints.updated_at fresh.
create or replace function public.touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists blueprints_touch on public.blueprints;
create trigger blueprints_touch
  before update on public.blueprints
  for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------------
-- ROW LEVEL SECURITY
-- Students: only their own data.   Faculty: read everything.
-- (The service-role key used in server code bypasses RLS.)
-- ---------------------------------------------------------------------

alter table public.profiles         enable row level security;
alter table public.projects         enable row level security;
alter table public.blueprints       enable row level security;
alter table public.progress_updates enable row level security;
alter table public.chat_messages    enable row level security;
alter table public.documents        enable row level security;

-- profiles
drop policy if exists "profiles_select" on public.profiles;
create policy "profiles_select" on public.profiles
  for select using (id = auth.uid() or public.is_faculty());

drop policy if exists "profiles_insert_own" on public.profiles;
create policy "profiles_insert_own" on public.profiles
  for insert with check (id = auth.uid());

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own" on public.profiles
  for update using (id = auth.uid()) with check (id = auth.uid());

-- projects
drop policy if exists "projects_student_all" on public.projects;
create policy "projects_student_all" on public.projects
  for all using (student_id = auth.uid()) with check (student_id = auth.uid());

drop policy if exists "projects_faculty_select" on public.projects;
create policy "projects_faculty_select" on public.projects
  for select using (public.is_faculty());

drop policy if exists "projects_faculty_update" on public.projects;
create policy "projects_faculty_update" on public.projects
  for update using (public.is_faculty()) with check (public.is_faculty());

-- blueprints
drop policy if exists "blueprints_student_all" on public.blueprints;
create policy "blueprints_student_all" on public.blueprints
  for all using (public.owns_project(project_id)) with check (public.owns_project(project_id));

drop policy if exists "blueprints_faculty_select" on public.blueprints;
create policy "blueprints_faculty_select" on public.blueprints
  for select using (public.is_faculty());

-- progress_updates
drop policy if exists "progress_student_all" on public.progress_updates;
create policy "progress_student_all" on public.progress_updates
  for all using (public.owns_project(project_id)) with check (public.owns_project(project_id));

drop policy if exists "progress_faculty_select" on public.progress_updates;
create policy "progress_faculty_select" on public.progress_updates
  for select using (public.is_faculty());

-- chat_messages
drop policy if exists "chat_student_all" on public.chat_messages;
create policy "chat_student_all" on public.chat_messages
  for all using (public.owns_project(project_id)) with check (public.owns_project(project_id));

drop policy if exists "chat_faculty_select" on public.chat_messages;
create policy "chat_faculty_select" on public.chat_messages
  for select using (public.is_faculty());

-- documents
drop policy if exists "documents_student_all" on public.documents;
create policy "documents_student_all" on public.documents
  for all using (public.owns_project(project_id)) with check (public.owns_project(project_id));

drop policy if exists "documents_faculty_select" on public.documents;
create policy "documents_faculty_select" on public.documents
  for select using (public.is_faculty());

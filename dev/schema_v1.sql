-- Schema v1 reconstitue d'apres les types de l'app, pour le serveur local
-- uniquement. Le vrai schema vit dans Supabase.

create role anon nologin;
create role authenticated nologin;
create schema auth;
create table auth.users (id uuid primary key default gen_random_uuid(), email text unique not null, password text not null);
create function auth.uid() returns uuid language sql stable as
  $$ select nullif(current_setting('request.uid', true), '')::uuid $$;
grant usage on schema auth, public to authenticated, anon;

create table profiles (
  id uuid primary key references auth.users on delete cascade, display_name text, weight_kg numeric, height_cm numeric,
  wingspan_cm numeric, sex text, age int, sports text[] not null default '{}', training_start_date date, goal text,
  experience_level text, created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create table exercises (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users on delete cascade, name text not null,
  primary_muscle_group text, secondary_muscle_groups text[] not null default '{}', default_sets int, default_reps int,
  default_weight numeric, default_rest_seconds int, warmup_enabled bool not null default false, warmup_config jsonb,
  pr_weight numeric, pr_reps int, counts_in_volume bool not null default true,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create table programs (
  id uuid primary key default gen_random_uuid(), owner_id uuid not null references auth.users on delete cascade, name text not null,
  description text, locked_by uuid, locked_at timestamptz, created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create table phases (
  id uuid primary key default gen_random_uuid(), program_id uuid not null references programs on delete cascade, name text not null,
  periodization_type text not null, order_index int not null default 0, volume_config jsonb,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create table weeks (
  id uuid primary key default gen_random_uuid(), phase_id uuid not null references phases on delete cascade, week_number int not null,
  is_deload bool not null default false, created_at timestamptz not null default now());
create table sessions (
  id uuid primary key default gen_random_uuid(), week_id uuid not null references weeks on delete cascade, name text not null,
  day_of_week int, order_index int not null default 0, created_at timestamptz not null default now());
create table session_blocks (
  id uuid primary key default gen_random_uuid(), session_id uuid not null references sessions on delete cascade,
  exercise_id uuid not null references exercises, order_index int not null default 0, sets int not null default 3, reps int not null default 10,
  weight numeric, weight_mode text not null default 'fixed', weight_pct numeric, set_overrides jsonb, set_reps_overrides jsonb,
  set_intensity jsonb, rest_seconds int, no_sets_mode bool not null default false, duration_minutes numeric, superset_group_id uuid,
  is_accessory bool not null default false, created_at timestamptz not null default now());
create table workout_logs (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users on delete cascade,
  session_id uuid not null references sessions on delete cascade, performed_on date not null, duration_seconds int,
  intensity_rating int, duration_rating int, relevance_rating int, created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(), unique (user_id, session_id, performed_on));
create table set_logs (
  id uuid primary key default gen_random_uuid(), workout_log_id uuid not null references workout_logs on delete cascade,
  session_block_id uuid not null references session_blocks on delete cascade, set_index int not null, actual_reps int,
  actual_weight numeric, completed bool not null default false, comment text, created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(), unique (workout_log_id, session_block_id, set_index));

create function owns_program(p uuid) returns bool language sql stable security definer as
  $$ select exists (select 1 from programs where id = p and owner_id = auth.uid()) $$;
create function owns_phase(p uuid) returns bool language sql stable security definer as
  $$ select owns_program(program_id) from phases where id = p $$;
create function owns_week(w uuid) returns bool language sql stable security definer as
  $$ select owns_phase(phase_id) from weeks where id = w $$;
create function owns_session(s uuid) returns bool language sql stable security definer as
  $$ select owns_week(week_id) from sessions where id = s $$;
create function owns_log(l uuid) returns bool language sql stable security definer as
  $$ select exists (select 1 from workout_logs where id = l and user_id = auth.uid()) $$;

alter table profiles enable row level security;       create policy p on profiles for all using (id = auth.uid());
alter table exercises enable row level security;      create policy p on exercises for all using (user_id = auth.uid());
alter table programs enable row level security;       create policy p on programs for all using (owner_id = auth.uid());
alter table phases enable row level security;         create policy p on phases for all using (owns_program(program_id));
alter table weeks enable row level security;          create policy p on weeks for all using (owns_phase(phase_id));
alter table sessions enable row level security;       create policy p on sessions for all using (owns_week(week_id));
alter table session_blocks enable row level security; create policy p on session_blocks for all using (owns_session(session_id));
alter table workout_logs enable row level security;   create policy p on workout_logs for all using (user_id = auth.uid());
alter table set_logs enable row level security;       create policy p on set_logs for all using (owns_log(workout_log_id));
grant select, insert, update, delete on all tables in schema public to authenticated;

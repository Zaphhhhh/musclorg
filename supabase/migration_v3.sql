-- MusclOrg v3 : remplacement d'un exercice en seance, RPE ressenti, poids de corps.
--
-- A coller dans l'editeur SQL de Supabase APRES migration_v2.sql et AVANT de
-- deployer cette version. Uniquement des ajouts : aucune valeur existante n'est
-- modifiee ou supprimee, et la version deja en ligne continue de fonctionner.
-- Le script peut etre relance sans risque.

begin;

-- 1. Series -------------------------------------------------------------------
-- exercise_id : exercice reellement fait quand il remplace celui du programme
-- ce jour-la. Vide = l'exercice prevu.

alter table public.set_logs
  add column if not exists exercise_id uuid references public.exercises (id),
  add column if not exists actual_rpe numeric check (actual_rpe is null or actual_rpe between 1 and 10);

create index if not exists set_logs_exercise_id_idx on public.set_logs (exercise_id) where exercise_id is not null;

-- 2. Exercices ou le poids du corps fait partie de la charge ---------------------

alter table public.exercises
  add column if not exists uses_bodyweight boolean not null default false;

-- 3. Pesees ---------------------------------------------------------------------

create table if not exists public.body_weights (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  measured_on date not null,
  weight_kg numeric not null check (weight_kg > 0),
  created_at timestamptz not null default now(),
  unique (user_id, measured_on)
);

alter table public.body_weights enable row level security;

drop policy if exists body_weights_owner on public.body_weights;
create policy body_weights_owner on public.body_weights
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

grant select, insert, update, delete on public.body_weights to authenticated;

commit;

-- Recharge le cache de schema de l'API.
notify pgrst, 'reload schema';

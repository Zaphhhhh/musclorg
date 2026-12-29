-- MusclOrg v2 : tableur, formules, salles et equivalences.
--
-- A coller dans l'editeur SQL de Supabase AVANT de deployer la v2.
-- Uniquement des ajouts : aucune colonne ni ligne existante n'est modifiee
-- ou supprimee, et la v1 continue de fonctionner apres execution.
-- Le script peut etre relance sans risque.

begin;

-- 1. Salles -----------------------------------------------------------------

create table if not exists public.gyms (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null,
  color text not null default '#338ced',
  order_index int not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists gyms_user_id_idx on public.gyms (user_id);

-- 2. Equivalence d'un exercice dans une salle ---------------------------------
-- charge dans la salle = charge du programme * ratio + offset_kg,
-- arrondie au pas de charge disponible (increment).

create table if not exists public.exercise_variants (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  exercise_id uuid not null references public.exercises (id) on delete cascade,
  gym_id uuid not null references public.gyms (id) on delete cascade,
  name text,
  ratio numeric not null default 1 check (ratio > 0),
  offset_kg numeric not null default 0,
  increment numeric check (increment is null or increment > 0),
  created_at timestamptz not null default now(),
  unique (exercise_id, gym_id)
);
create index if not exists exercise_variants_user_id_idx on public.exercise_variants (user_id);
create index if not exists exercise_variants_gym_id_idx on public.exercise_variants (gym_id);

alter table public.gyms enable row level security;
alter table public.exercise_variants enable row level security;

drop policy if exists gyms_owner on public.gyms;
create policy gyms_owner on public.gyms
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- Une equivalence ne peut relier que son propre exercice et sa propre salle.
drop policy if exists exercise_variants_owner on public.exercise_variants;
create policy exercise_variants_owner on public.exercise_variants
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and exists (select 1 from public.gyms g where g.id = gym_id and g.user_id = (select auth.uid()))
    and exists (select 1 from public.exercises e where e.id = exercise_id and e.user_id = (select auth.uid()))
  );

grant select, insert, update, delete on public.gyms, public.exercise_variants to authenticated;

-- 3. Lignes du tableur --------------------------------------------------------
-- slot_key relie la meme seance d'une semaine a l'autre, row_key la meme ligne
-- d'exercice. Les donnees v1 sont rattachees une seule fois, a la creation des
-- colonnes : par nom de seance, puis par exercice dans cette seance.

do $$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'sessions' and column_name = 'slot_key'
  ) then
    alter table public.sessions add column slot_key uuid not null default gen_random_uuid();

    with numbered as (
      select s.id, w.phase_id, w.week_number, s.order_index, lower(trim(s.name)) as label,
             row_number() over (
               partition by s.week_id, lower(trim(s.name)) order by s.order_index, s.id
             ) as occurrence
      from public.sessions s
      join public.weeks w on w.id = s.week_id
    ), keyed as (
      select id, first_value(id) over (
               partition by phase_id, label, occurrence order by week_number, order_index, id
             ) as key
      from numbered
    )
    update public.sessions s set slot_key = keyed.key from keyed where keyed.id = s.id;
  end if;

  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'session_blocks' and column_name = 'row_key'
  ) then
    alter table public.session_blocks add column row_key uuid not null default gen_random_uuid();

    with numbered as (
      select b.id, b.exercise_id, b.order_index, w.phase_id, w.week_number, s.slot_key,
             row_number() over (
               partition by b.session_id, b.exercise_id order by b.order_index, b.id
             ) as occurrence
      from public.session_blocks b
      join public.sessions s on s.id = b.session_id
      join public.weeks w on w.id = s.week_id
    ), keyed as (
      select id, first_value(id) over (
               partition by phase_id, slot_key, exercise_id, occurrence
               order by week_number, order_index, id
             ) as key
      from numbered
    )
    update public.session_blocks b set row_key = keyed.key from keyed where keyed.id = b.id;
  end if;
end $$;

-- Formules des cellules : {"kg": "=prec+2,5", "reps": "...", "sets": "..."}
alter table public.session_blocks
  add column if not exists formulas jsonb not null default '{}'::jsonb;

-- 4. Journal : ou, et par rapport a quel objectif -------------------------------

alter table public.workout_logs
  add column if not exists gym_id uuid references public.gyms (id) on delete set null;

-- planned_weight est la charge prevue dans la salle du jour, planned_ref_weight
-- la meme charge exprimee dans l'unite du programme.
alter table public.set_logs
  add column if not exists planned_reps int,
  add column if not exists planned_weight numeric,
  add column if not exists planned_ref_weight numeric;

commit;

-- Recharge le cache de schema de l'API.
notify pgrst, 'reload schema';

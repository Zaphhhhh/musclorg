-- MusclOrg v4 : options d'exercice sur une ligne du tableur.
--
-- A coller dans l'editeur SQL de Supabase APRES migration_v3.sql et AVANT de
-- deployer cette version. Un seul ajout : aucune valeur existante n'est
-- modifiee ou supprimee, et la version deja en ligne continue de fonctionner.
-- Le script peut etre relance sans risque.

begin;

-- [{ "exercise_id": uuid, "gym_ids": [uuid], "step_kg": number | null }], 3 au
-- plus en plus de l'exercice principal. gym_ids : salles ou l'option est
-- choisie d'office. step_kg : charge ajoutee apres chaque seance reussie.
alter table public.session_blocks
  add column if not exists alternatives jsonb not null default '[]'
  check (case when jsonb_typeof(alternatives) = 'array' then jsonb_array_length(alternatives) <= 3 else false end);

commit;

-- Recharge le cache de schema de l'API.
notify pgrst, 'reload schema';

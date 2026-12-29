-- Donnees comme la v1 les laissait : 4 semaines saisies a la main, 2 faites.
do $$
declare
  u uuid; prog uuid; ph uuid; w uuid; s uuid; b uuid; l uuid;
  bench uuid; row_ uuid; lat uuid; squat uuid; bike uuid;
  wk int; i int; d date;
begin
  insert into auth.users (email, password) values ('demo@musclorg.test', 'demo1234') returning id into u;
  insert into auth.users (email, password) values ('autre@musclorg.test', 'demo1234');
  insert into profiles (id, display_name) select id, split_part(email, '@', 1) from auth.users;
  insert into exercises (user_id, name, primary_muscle_group, secondary_muscle_groups, pr_weight, pr_reps)
    values (u, 'Développé couché barre', 'Pecs', '{Triceps,Epaules}', 82.5, 5) returning id into bench;
  insert into exercises (user_id, name, primary_muscle_group, secondary_muscle_groups) values (u, 'Rowing barre', 'Dos', '{Biceps}') returning id into row_;
  insert into exercises (user_id, name, primary_muscle_group) values (u, 'Élévations latérales', 'Epaules') returning id into lat;
  insert into exercises (user_id, name, primary_muscle_group, secondary_muscle_groups, pr_weight, pr_reps) values (u, 'Squat barre', 'Quadriceps', '{Fessiers}', 120, 3) returning id into squat;
  insert into exercises (user_id, name, primary_muscle_group) values (u, 'Rameur', 'Cardio') returning id into bike;
  insert into programs (owner_id, name) values (u, 'Force 2026') returning id into prog;
  insert into phases (program_id, name, periodization_type) values (prog, 'Bloc 1', 'lineaire') returning id into ph;
  for wk in 1..4 loop
    insert into weeks (phase_id, week_number, is_deload) values (ph, wk, wk = 4) returning id into w;
    d := current_date - 21 + wk * 7;
    -- Haut du corps
    insert into sessions (week_id, name, day_of_week, order_index) values (w, 'Haut', 1, 0) returning id into s;
    if wk <= 2 then insert into workout_logs (user_id, session_id, performed_on, duration_seconds, intensity_rating) values (u, s, d, 3900, 7) returning id into l; end if;
    insert into session_blocks (session_id, exercise_id, order_index, sets, reps, weight, rest_seconds, set_intensity)
      values (s, bench, 0, 3, 8, 70 + wk * 2.5, 180, '[{"type":"rpe","value":8},{"type":"rpe","value":8},{"type":"rpe","value":9}]') returning id into b;
    if wk <= 2 then for i in 0..2 loop
      insert into set_logs (workout_log_id, session_block_id, set_index, actual_reps, actual_weight, completed) values (l, b, i, case when wk = 2 and i = 2 then 6 else 8 end, 70 + wk * 2.5, true);
    end loop; end if;
    insert into session_blocks (session_id, exercise_id, order_index, sets, reps, weight, rest_seconds, set_overrides)
      values (s, row_, 1, 3, 10, 60, 120, '[{"mode":"fixed","value":65},null,null]') returning id into b;
    if wk <= 2 then for i in 0..2 loop
      insert into set_logs (workout_log_id, session_block_id, set_index, actual_reps, actual_weight, completed) values (l, b, i, 10, case when i = 0 then 65 else 60 end, true);
    end loop; end if;
    if wk >= 2 then insert into session_blocks (session_id, exercise_id, order_index, sets, reps, weight, rest_seconds) values (s, lat, 2, 4, 15, 10, 60); end if;
    -- Bas du corps
    insert into sessions (week_id, name, day_of_week, order_index) values (w, 'Bas ', 4, 1) returning id into s;
    insert into session_blocks (session_id, exercise_id, order_index, sets, reps, weight_mode, weight_pct, rest_seconds) values (s, squat, 0, 4, 5, 'pct_pr', 70 + wk * 2.5, 240) returning id into b;
    insert into session_blocks (session_id, exercise_id, order_index, no_sets_mode, duration_minutes) values (s, bike, 1, true, 12);
    if wk = 1 then
      insert into workout_logs (user_id, session_id, performed_on) values (u, s, d + 2) returning id into l;
      for i in 0..3 loop insert into set_logs (workout_log_id, session_block_id, set_index, actual_reps, actual_weight, completed) values (l, b, i, 5, 87, true); end loop;
    end if;
  end loop;
end $$;

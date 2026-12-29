export interface WorkoutLog {
  id: string
  user_id: string
  session_id: string
  gym_id: string | null
  performed_on: string // date ISO (YYYY-MM-DD)
  duration_seconds: number | null
  intensity_rating: number | null
  duration_rating: number | null
  relevance_rating: number | null
  created_at: string
  updated_at: string
}

export interface SetLog {
  id: string
  workout_log_id: string
  session_block_id: string
  set_index: number
  actual_reps: number | null
  actual_weight: number | null
  // Objectif au moment de la serie, dans la salle du jour...
  planned_reps: number | null
  planned_weight: number | null
  // ...et la meme charge dans l'unite du programme
  planned_ref_weight: number | null
  actual_rpe: number | null
  // Exercice fait a la place de celui du programme, null = celui prevu
  exercise_id: string | null
  completed: boolean
  comment: string | null
  created_at: string
  updated_at: string
}

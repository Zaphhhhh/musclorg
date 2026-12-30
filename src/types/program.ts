export const PERIODIZATION_TYPES = ['lineaire', 'oscillatoire', 'flat', 'custom'] as const
export type PeriodizationType = (typeof PERIODIZATION_TYPES)[number]

export const PERIODIZATION_LABELS: Record<PeriodizationType, string> = {
  lineaire: 'Linéaire',
  oscillatoire: 'Oscillatoire',
  flat: 'Constante',
  custom: 'Libre',
}

export const DAYS_OF_WEEK = [
  'Lundi',
  'Mardi',
  'Mercredi',
  'Jeudi',
  'Vendredi',
  'Samedi',
  'Dimanche',
] as const

export interface Program {
  id: string
  owner_id: string
  name: string
  description: string | null
  locked_by: string | null
  locked_at: string | null
  created_at: string
  updated_at: string
}

export interface Phase {
  id: string
  program_id: string
  name: string
  periodization_type: PeriodizationType
  order_index: number
  volume_config: Record<string, unknown> | null
  created_at: string
  updated_at: string
}

export interface Week {
  id: string
  phase_id: string
  week_number: number
  is_deload: boolean
  created_at: string
}

export interface Session {
  id: string
  week_id: string
  // Meme cle = meme seance d'une semaine a l'autre
  slot_key: string
  name: string
  day_of_week: number | null // 1 = Lundi ... 7 = Dimanche
  order_index: number
  created_at: string
}

export interface SetOverride {
  mode: 'fixed' | 'pct_pr'
  value: number
}

export interface SetIntensity {
  type: 'rir' | 'rpe'
  value: number // 1 a 10
}

export type PlanField = 'sets' | 'reps' | 'kg'

// Un exercice qui peut prendre la place du principal
export interface Alternative {
  exercise_id: string
  gym_ids: string[] // salles ou il est choisi d'office
  step_kg: number | null // ajoute apres chaque seance reussie, null = pas de progression
}

export interface SessionBlock {
  id: string
  session_id: string
  // Meme cle = meme ligne du tableur d'une semaine a l'autre
  row_key: string
  exercise_id: string
  alternatives: Alternative[]
  order_index: number
  sets: number
  reps: number
  weight: number | null
  weight_mode: 'fixed' | 'pct_pr'
  weight_pct: number | null
  // Surcharge manuelle par serie, indexee comme la liste renvoyee par
  // computeSets(). Peut etre un poids fixe ou un % de PR, au choix de
  // chaque serie individuellement. null/absent = utilise le calcul auto.
  set_overrides: (SetOverride | null)[] | null
  // Surcharge du nombre de reps par serie individuelle, meme indexation.
  set_reps_overrides: (number | null)[] | null
  // RIR ou RPE cible par serie individuelle, meme indexation.
  set_intensity: (SetIntensity | null)[] | null
  rest_seconds: number | null
  // Mode "sans series": pour un exo cardio/duree libre (velo 10min,
  // etirements...). Quand actif, series/reps/poids ne sont pas
  // pertinents, seule duration_minutes compte.
  no_sets_mode: boolean
  duration_minutes: number | null
  // Formules des cellules, prioritaires sur sets/reps/weight
  formulas: Partial<Record<PlanField, string>>
  superset_group_id: string | null
  is_accessory: boolean
  created_at: string
}

// Arbre complet tel que renvoye par la requete Supabase imbriquee
export interface WeekWithSessions extends Week {
  sessions: SessionWithBlocks[]
}
export interface SessionWithBlocks extends Session {
  session_blocks: SessionBlock[]
}
export interface PhaseWithWeeks extends Phase {
  weeks: WeekWithSessions[]
}
export interface ProgramWithTree extends Program {
  phases: PhaseWithWeeks[]
}

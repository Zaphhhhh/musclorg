import type { ExerciseVariant } from '../types/exercise'
import type { SetLog } from '../types/workoutLog'
import { round } from './format'

export const GYM_COLORS = ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b']
export const DEFAULT_STEP = 2.5

type Conversion = Pick<ExerciseVariant, 'ratio' | 'offset_kg' | 'increment'>

export function toGym(ref: number | null, variant: Conversion | null | undefined): number | null {
  if (ref == null) return null
  if (!variant) return round(ref, 0.25)
  return round(ref * variant.ratio + variant.offset_kg, variant.increment ?? 0.25)
}

export function toRef(kg: number, variant: Conversion | null | undefined): number {
  if (!variant) return kg
  return round((kg - variant.offset_kg) / variant.ratio, 0.25)
}

// Charge reelle ramenee a l'unite du programme. Si la charge prevue ici a ete
// respectee, on reprend l'objectif exact : sans ca, l'arrondi au pas de la
// machine ferait deriver la progression a chaque changement de salle.
export function logRefWeight(
  log: Pick<SetLog, 'actual_weight' | 'planned_weight' | 'planned_ref_weight'>,
  variant: Conversion | null | undefined
): number | null {
  if (log.actual_weight == null) return null
  if (log.planned_ref_weight != null && log.actual_weight === log.planned_weight) {
    return log.planned_ref_weight
  }
  return toRef(log.actual_weight, variant)
}

// Formule d'Epley. Au-dela de 12 reps l'estimation ne veut plus dire grand-chose.
export function estimate1RM(kg: number, reps: number | null): number | null {
  if (!reps || reps < 1 || reps > 12 || kg <= 0) return null
  return reps === 1 ? kg : kg * (1 + reps / 30)
}

export function describeVariant(v: Conversion): string {
  const parts = [`× ${String(Math.round(v.ratio * 1000) / 1000).replace('.', ',')}`]
  if (v.offset_kg) {
    parts.push(`${v.offset_kg > 0 ? '+' : '−'} ${String(Math.abs(v.offset_kg)).replace('.', ',')} kg`)
  }
  return parts.join(' ')
}

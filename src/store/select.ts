import type { Exercise, ExerciseVariant } from '../types/exercise'
import type { ProgramWithTree } from '../types/program'
import type { SetLog, WorkoutLog } from '../types/workoutLog'
import { logRefWeight } from '../lib/gyms'
import type { Actual } from '../sheet/evaluate'
import type { Tables } from './tables'

// Tout ce qui se deduit des tables, sans React ni reseau.

// Memorise un calcul par version d'une table : plusieurs composants le
// partagent sans le refaire.
function derive<K extends keyof Tables, T>(keys: K[], compute: (t: Pick<Tables, K>) => T) {
  let seen: unknown[] = []
  let value: T
  return (tables: Tables) => {
    const inputs = keys.map((k) => tables[k])
    if (!seen.length || inputs.some((x, i) => x !== seen[i])) {
      value = compute(tables)
      seen = inputs
    }
    return value
  }
}

export function groupBy<T>(items: T[], key: (item: T) => string): Map<string, T[]> {
  const map = new Map<string, T[]>()
  for (const item of items) {
    const list = map.get(key(item))
    if (list) list.push(item)
    else map.set(key(item), [item])
  }
  return map
}

export const selectPrograms = derive(
  ['programs', 'phases', 'weeks', 'sessions', 'session_blocks'],
  (t): ProgramWithTree[] => {
    const order = (a: { order_index: number }, b: { order_index: number }) => a.order_index - b.order_index
    const blocks = groupBy(t.session_blocks, (b) => b.session_id)
    const sessions = groupBy(t.sessions, (s) => s.week_id)
    const weeks = groupBy(t.weeks, (w) => w.phase_id)
    const phases = groupBy(t.phases, (p) => p.program_id)
    return [...t.programs]
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .map((program) => ({
        ...program,
        phases: (phases.get(program.id) ?? []).sort(order).map((phase) => ({
          ...phase,
          weeks: (weeks.get(phase.id) ?? [])
            .sort((a, b) => a.week_number - b.week_number)
            .map((week) => ({
              ...week,
              sessions: (sessions.get(week.id) ?? []).sort(order).map((session) => ({
                ...session,
                session_blocks: (blocks.get(session.id) ?? []).sort(order),
              })),
            })),
        })),
      }))
  }
)

export const variantKey = (exerciseId: string, gymId: string) => `${exerciseId}|${gymId}`

export interface Lookup {
  exercises: Map<string, Exercise>
  variants: Map<string, ExerciseVariant>
  logs: Map<string, WorkoutLog>
  setsByLog: Map<string, SetLog[]>
  logsBySession: Map<string, WorkoutLog[]> // plus recent d'abord
  doneByBlock: Map<string, SetLog[]> // series validees de la derniere seance
  actuals: Map<string, Actual>
  exerciseOf: Map<string, string> // bloc -> exercice
  rowOf: Map<string, string> // bloc -> ligne du tableur
  exerciseOfSet(s: Pick<SetLog, 'exercise_id' | 'session_block_id'>): string // remplacement compris
  deloads: Set<string> // seances des semaines de decharge
  bodyWeightAt(date: string): number | null
  variantOf(exerciseId: string, gymId: string | null | undefined): ExerciseVariant | null
}

export const selectLookup = derive(
  ['exercises', 'exercise_variants', 'workout_logs', 'set_logs', 'session_blocks', 'body_weights', 'profiles', 'weeks', 'sessions'],
  (t): Lookup => {
    const variants = new Map(t.exercise_variants.map((v) => [variantKey(v.exercise_id, v.gym_id), v]))
    const variantOf: Lookup['variantOf'] = (exerciseId, gymId) =>
      (gymId && variants.get(variantKey(exerciseId, gymId))) || null
    const logs = new Map(t.workout_logs.map((l) => [l.id, l]))
    const setsByLog = groupBy(t.set_logs, (s) => s.workout_log_id)
    const logsBySession = groupBy(
      [...t.workout_logs].sort((a, b) => b.performed_on.localeCompare(a.performed_on)),
      (l) => l.session_id
    )
    const exerciseOf = new Map(t.session_blocks.map((b) => [b.id, b.exercise_id]))
    const rowOf = new Map(t.session_blocks.map((b) => [b.id, b.row_key]))

    const exerciseOfSet: Lookup['exerciseOfSet'] = (s) => s.exercise_id ?? exerciseOf.get(s.session_block_id) ?? ''

    const deloadWeeks = new Set(t.weeks.filter((w) => w.is_deload).map((w) => w.id))
    const deloads = new Set(t.sessions.filter((s) => deloadWeeks.has(s.week_id)).map((s) => s.id))

    // Derniere pesee connue a cette date, sinon la premiere qui suit.
    const weighed = [...t.body_weights].sort((a, b) => a.measured_on.localeCompare(b.measured_on))
    const bodyWeightAt: Lookup['bodyWeightAt'] = (date) => {
      let found = weighed[0]?.weight_kg ?? t.profiles[0]?.weight_kg ?? null
      for (const w of weighed) if (w.measured_on <= date) found = w.weight_kg
      return found
    }

    const doneByBlock = new Map<string, SetLog[]>()
    const actuals = new Map<string, Actual>()
    for (const sessionLogs of logsBySession.values()) {
      for (const log of sessionLogs) {
        const done = groupBy((setsByLog.get(log.id) ?? []).filter((s) => s.completed), (s) => s.session_block_id)
        for (const [blockId, sets] of done) {
          if (doneByBlock.has(blockId)) continue
          sets.sort((a, b) => a.set_index - b.set_index)
          doneByBlock.set(blockId, sets)
          const variant = variantOf(exerciseOf.get(blockId) ?? '', log.gym_id)
          // Les series faites sur un autre exercice ne disent rien de celui-ci.
          const own = sets.filter((s) => !s.exercise_id || s.exercise_id === exerciseOf.get(blockId))
          const weights = own.map((s) => logRefWeight(s, variant)).filter((w) => w != null)
          const reps = own.map((s) => s.actual_reps).filter((r) => r != null)
          const rpes = own.map((s) => s.actual_rpe).filter((r) => r != null)
          actuals.set(blockId, {
            kg: weights.length ? Math.max(...weights) : null,
            reps: reps.length ? Math.min(...reps) : null,
            rpe: rpes.length ? Math.max(...rpes) : null,
            sets: own.length,
            bySet: own.reduce<NonNullable<Actual['bySet']>>((all, s) => {
              all[s.set_index] = { kg: logRefWeight(s, variant), reps: s.actual_reps, rpe: s.actual_rpe }
              return all
            }, []),
          })
        }
      }
    }

    return {
      exercises: new Map(t.exercises.map((e) => [e.id, e])),
      variants, logs, setsByLog, logsBySession, doneByBlock, actuals, exerciseOf, rowOf, exerciseOfSet, deloads, bodyWeightAt, variantOf,
    }
  }
)

import type { Exercise, ExerciseVariant, Gym } from '../types/exercise'
import type { Phase, Program, Session, SessionBlock, Week } from '../types/program'
import type { BodyWeight, Profile } from '../types/profile'
import type { SetLog, WorkoutLog } from '../types/workoutLog'

export interface Tables {
  profiles: Profile[]
  body_weights: BodyWeight[]
  gyms: Gym[]
  exercise_variants: ExerciseVariant[]
  exercises: Exercise[]
  programs: Program[]
  phases: Phase[]
  weeks: Week[]
  sessions: Session[]
  session_blocks: SessionBlock[]
  workout_logs: WorkoutLog[]
  set_logs: SetLog[]
}
export type TableName = keyof Tables
export type Row<T extends TableName> = Tables[T][number]

export const TABLES: TableName[] = [
  'profiles', 'gyms', 'body_weights', 'exercise_variants', 'exercises', 'programs', 'phases',
  'weeks', 'sessions', 'session_blocks', 'workout_logs', 'set_logs',
]

export const emptyTables = (): Tables => ({
  profiles: [], body_weights: [], gyms: [], exercise_variants: [], exercises: [], programs: [], phases: [],
  weeks: [], sessions: [], session_blocks: [], workout_logs: [], set_logs: [],
})

type AnyRow = { id: string } & Record<string, unknown>

export type Op =
  | { kind: 'insert'; table: TableName; rows: AnyRow[] }
  | { kind: 'update'; table: TableName; id: string; patch: Record<string, unknown> }
  | { kind: 'delete'; table: TableName; ids: string[] }

export const insert = <T extends TableName>(table: T, rows: Row<T>[]): Op => ({
  kind: 'insert', table, rows: rows as unknown as AnyRow[],
})
export const update = <T extends TableName>(table: T, id: string, patch: Partial<Row<T>>): Op => ({
  kind: 'update', table, id, patch: patch as Record<string, unknown>,
})
export const remove = (table: TableName, ids: string[]): Op => ({ kind: 'delete', table, ids })

// Ce que la base supprime en cascade, rejoue localement.
const CHILDREN: Partial<Record<TableName, [TableName, string][]>> = {
  programs: [['phases', 'program_id']],
  phases: [['weeks', 'phase_id']],
  weeks: [['sessions', 'week_id']],
  sessions: [['session_blocks', 'session_id'], ['workout_logs', 'session_id']],
  session_blocks: [['set_logs', 'session_block_id']],
  workout_logs: [['set_logs', 'workout_log_id']],
  gyms: [['exercise_variants', 'gym_id']],
  exercises: [['exercise_variants', 'exercise_id']],
}

export function applyOp(tables: Tables, op: Op): Tables {
  const next = { ...tables } as unknown as Record<TableName, AnyRow[]>
  if (op.kind === 'insert') {
    const known = new Set(next[op.table].map((r) => r.id))
    next[op.table] = [...next[op.table], ...op.rows.filter((r) => !known.has(r.id))]
  } else if (op.kind === 'update') {
    next[op.table] = next[op.table].map((r) => (r.id === op.id ? { ...r, ...op.patch } : r))
  } else {
    const drop = (table: TableName, ids: Set<unknown>) => {
      if (!ids.size) return
      next[table] = next[table].filter((r) => !ids.has(r.id))
      for (const [child, key] of CHILDREN[table] ?? []) {
        drop(child, new Set(next[child].filter((r) => ids.has(r[key])).map((r) => r.id)))
      }
      if (table === 'gyms') {
        next.workout_logs = next.workout_logs.map((l) => (ids.has(l.gym_id) ? { ...l, gym_id: null } : l))
      }
    }
    drop(op.table, new Set(op.ids))
  }
  return next as unknown as Tables
}

// Retire des series. Une seance ou il ne reste aucune serie validee part avec :
// sinon elle resterait vide dans le journal.
export function removeSets(tables: Tables, ids: string[]): Op[] {
  const gone = new Set(ids)
  const logs = new Set(tables.set_logs.filter((s) => gone.has(s.id)).map((s) => s.workout_log_id))
  for (const s of tables.set_logs) if (s.completed && !gone.has(s.id)) logs.delete(s.workout_log_id)
  const rest = tables.set_logs.filter((s) => gone.has(s.id) && !logs.has(s.workout_log_id)).map((s) => s.id)
  return [
    ...(rest.length ? [remove('set_logs', rest)] : []),
    ...(logs.size ? [remove('workout_logs', [...logs])] : []),
  ]
}

// L'operation inverse, pour Ctrl+Z. Une suppression ne s'annule pas (elle
// emporte des lignes en cascade), elle est toujours confirmee avant.
export function invertOp(tables: Tables, op: Op): Op | null {
  if (op.kind === 'insert') return { kind: 'delete', table: op.table, ids: op.rows.map((r) => r.id) }
  if (op.kind === 'delete') return null
  const row = (tables[op.table] as unknown as AnyRow[]).find((r) => r.id === op.id)
  if (!row) return null
  return { ...op, patch: Object.fromEntries(Object.keys(op.patch).map((k) => [k, row[k] ?? null])) }
}

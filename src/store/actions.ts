import type { Exercise, ExerciseVariant, Gym, MuscleGroup } from '../types/exercise'
import type {
  PeriodizationType, PhaseWithWeeks, PlanField, Program, ProgramWithTree, Session, SessionBlock, Week,
} from '../types/program'
import type { SetLog, WorkoutLog } from '../types/workoutLog'
import type { BodyWeight } from '../types/profile'
import { GYM_COLORS } from '../lib/gyms'
import { round } from '../lib/format'
import { dropWeek, remapRows } from '../sheet/formula'
import { createEvaluator, type Evaluator } from '../sheet/evaluate'
import { shiftLoad } from '../sheet/edit'
import type { Sheet, SheetRow, SheetSlot } from '../sheet/model'
import { moveWeekPatches, nextWeekBlocks, weekNumbers } from '../sheet/weeks'
import { currentUserId, getState, mutate } from './store'
import { selectLookup } from './select'
import { insert, remove, removeSets, update, type Op } from './tables'

const uid = () => crypto.randomUUID()
const now = () => new Date().toISOString()

// --- Exercices et salles ---

export function createExercise(name: string, group: MuscleGroup | null, extra: Partial<Exercise> = {}): Exercise {
  const exercise: Exercise = {
    id: uid(), user_id: currentUserId(), name, primary_muscle_group: group, secondary_muscle_groups: [],
    default_sets: null, default_reps: null, default_weight: null, default_rest_seconds: null,
    warmup_enabled: false, warmup_config: null, pr_weight: null, pr_reps: null, counts_in_volume: true, uses_bodyweight: false,
    created_at: now(), updated_at: now(), ...extra,
  }
  mutate([insert('exercises', [exercise])])
  return exercise
}

export const updateExercise = (id: string, patch: Partial<Exercise>) => mutate([update('exercises', id, patch)])
export const deleteExercise = (id: string) => mutate([remove('exercises', [id])])

export function createGym(name: string): Gym {
  const { gyms } = getState().tables
  const color = GYM_COLORS.find((c) => !gyms.some((g) => g.color === c)) ?? GYM_COLORS[gyms.length % GYM_COLORS.length]
  const gym: Gym = {
    id: uid(), user_id: currentUserId(), name, color,
    order_index: Math.max(-1, ...gyms.map((g) => g.order_index)) + 1, created_at: now(),
  }
  mutate([insert('gyms', [gym])])
  return gym
}
export const updateGym = (id: string, patch: Partial<Gym>) => mutate([update('gyms', id, patch)])
export const deleteGym = (id: string) => mutate([remove('gyms', [id])])

export type VariantInput = Pick<ExerciseVariant, 'name' | 'ratio' | 'offset_kg' | 'increment'>

export function saveVariant(exerciseId: string, gymId: string, input: VariantInput) {
  const existing = getState().tables.exercise_variants.find((v) => v.exercise_id === exerciseId && v.gym_id === gymId)
  mutate([
    existing
      ? update('exercise_variants', existing.id, input)
      : insert('exercise_variants', [
          { id: uid(), user_id: currentUserId(), exercise_id: exerciseId, gym_id: gymId, created_at: now(), ...input },
        ]),
  ])
}
export const deleteVariant = (id: string) => mutate([remove('exercise_variants', [id])])

// --- Programmes et cycles ---

export function createProgram(name: string, description: string | null = null): Program {
  const program: Program = {
    id: uid(), owner_id: currentUserId(), name, description, locked_by: null, locked_at: null,
    created_at: now(), updated_at: now(),
  }
  mutate([insert('programs', [program])])
  return program
}
export const updateProgram = (id: string, patch: Partial<Program>) => mutate([update('programs', id, patch)])
export const deleteProgram = (id: string) => mutate([remove('programs', [id])])

const makeWeek = (phaseId: string, n: number, deload: boolean): Week => ({
  id: uid(), phase_id: phaseId, week_number: n, is_deload: deload, created_at: now(),
})
const makeSession = (weekId: string, slot: Pick<Session, 'slot_key' | 'name' | 'day_of_week' | 'order_index'>): Session => ({
  id: uid(), week_id: weekId, created_at: now(),
  slot_key: slot.slot_key, name: slot.name, day_of_week: slot.day_of_week, order_index: slot.order_index,
})
const cloneBlock = (b: SessionBlock, sessionId: string, patch: Partial<SessionBlock> = {}): SessionBlock => ({
  ...b, id: uid(), session_id: sessionId, created_at: now(), ...patch,
})

export interface CycleInput {
  name: string
  type: PeriodizationType
  weeks: number
  deload: number[] // numeros de semaine
}

export const DELOAD_FORMULAS = { kg: '=prec*80%', reps: '=prec', sets: '=prec' }

export function createCycle(program: ProgramWithTree, input: CycleInput): string {
  const id = uid()
  mutate([
    insert('phases', [{
      id, program_id: program.id, name: input.name, periodization_type: input.type,
      order_index: Math.max(-1, ...program.phases.map((p) => p.order_index)) + 1,
      volume_config: null, created_at: now(), updated_at: now(),
    }]),
    insert('weeks', Array.from({ length: input.weeks }, (_, i) => makeWeek(id, i + 1, input.deload.includes(i + 1)))),
  ])
  return id
}

// Copie un cycle vers un programme. Avec un evaluateur, les charges de la
// premiere semaine repartent des dernieres valeurs atteintes dans le cycle
// d'origine (perf reelle si elle existe, sinon l'objectif).
export function copyCycle(source: Sheet, target: ProgramWithTree, name: string, from: Evaluator | null): string {
  const id = uid()
  const { actuals } = selectLookup(getState().tables)
  const weeks: Week[] = []
  const sessions: Session[] = []
  const blocks: SessionBlock[] = []

  // Ce que chaque ligne a gagne depuis le depart du cycle copie : toutes les
  // charges ecrites en dur sont decalees d'autant, pour garder la progression.
  const gains = new Map<string, number>()
  for (const row of from ? source.rows : []) {
    const start = from!.cell(row.key, row.cells.findIndex((c) => c != null), 'kg').value
    const kg = lastReached(source, row, from!, actuals)
    if (start != null && kg != null) gains.set(row.key, kg - start)
  }

  source.weeks.forEach((week, w) => {
    const newWeek = makeWeek(id, w + 1, week.is_deload)
    weeks.push(newWeek)
    for (const slot of source.slots) {
      const session = slot.sessions[w]
      if (!session) continue
      const newSession = makeSession(newWeek.id, session)
      sessions.push(newSession)
      for (const row of slot.rows) {
        const block = row.cells[w]
        if (!block) continue
        blocks.push(cloneBlock(block, newSession.id, { row_key: row.key, ...shiftLoad(block, gains.get(row.key) ?? 0) }))
      }
    }
  })

  mutate([
    insert('phases', [{
      ...phaseOnly(source.phase), id, program_id: target.id, name,
      order_index: Math.max(-1, ...target.phases.map((p) => p.order_index)) + 1,
      created_at: now(), updated_at: now(),
    }]),
    ...(weeks.length ? [insert('weeks', weeks)] : []),
    ...(sessions.length ? [insert('sessions', sessions)] : []),
    ...(blocks.length ? [insert('session_blocks', blocks)] : []),
  ])
  return id
}

function phaseOnly({ weeks: _weeks, ...phase }: PhaseWithWeeks) {
  return phase
}

function lastReached(
  sheet: Sheet, row: SheetRow, ev: Evaluator, actuals: Map<string, { kg: number | null }>
): number | null {
  for (let w = sheet.weeks.length - 1; w >= 0; w--) {
    const block = row.cells[w]
    if (!block || sheet.weeks[w].is_deload) continue
    const kg = actuals.get(block.id)?.kg
    if (kg != null) return kg
  }
  for (let w = sheet.weeks.length - 1; w >= 0; w--) {
    if (!row.cells[w] || sheet.weeks[w].is_deload) continue
    const kg = ev.cell(row.key, w, 'kg').value
    if (kg != null) return round(kg, 0.25)
  }
  return null
}

export const updatePhase = (id: string, patch: { name?: string; periodization_type?: PeriodizationType }) =>
  mutate([update('phases', id, patch)])
export const deletePhase = (id: string) => mutate([remove('phases', [id])])

// Nouvelle semaine : memes seances et memes lignes. Une charge ecrite en dur
// devient "=prec" pour rester liee ; une formule est recopiee telle quelle.
export function addWeek(sheet: Sheet, deload: boolean) {
  const n = sheet.weeks.length
  const week = makeWeek(sheet.phase.id, Math.max(0, ...sheet.weeks.map((w) => w.week_number)) + 1, deload)
  // Modele : la derniere semaine normale, pas une decharge.
  let from = n - 1
  while (from > 0 && sheet.weeks[from].is_deload) from--
  const sessions: Session[] = []
  const blocks: SessionBlock[] = []
  for (const slot of n ? sheet.slots : []) {
    const model = slot.sessions[from]
    if (!model) continue
    const session = makeSession(week.id, model)
    sessions.push(session)
    for (const row of slot.rows) {
      const block = row.cells[from]
      if (block) blocks.push(cloneBlock(block, session.id, { row_key: row.key, ...linked(block, deload) }))
    }
  }
  mutate(
    [
      insert('weeks', [week]),
      ...(sessions.length ? [insert('sessions', sessions)] : []),
      ...(blocks.length ? [insert('session_blocks', blocks)] : []),
    ],
    { undo: true }
  )
}

function linked(block: SessionBlock, deload: boolean): Partial<SessionBlock> {
  if (block.no_sets_mode) return {}
  if (deload) return { formulas: { ...DELOAD_FORMULAS }, set_overrides: null, set_reps_overrides: null, weight_mode: 'fixed' }
  const formulas = { ...block.formulas }
  // Des charges differentes par serie ou un % de record se recopient, ils n'ont pas d'equivalent "=prec".
  const custom = block.weight_mode === 'pct_pr' || block.set_overrides?.some((o) => o != null)
  if (!formulas.kg && !custom && block.weight != null) formulas.kg = '=prec'
  return { formulas }
}

export function setDeload(week: Week, is_deload: boolean) {
  mutate([update('weeks', week.id, { is_deload })], { undo: true })
}

export function moveWeek(sheet: Sheet, from: number, to: number) {
  if (from === to || !sheet.weeks[from] || !sheet.weeks[to]) return
  const { actuals, exercises } = selectLookup(getState().tables)
  const patches = moveWeekPatches(sheet, from, to, (s) =>
    createEvaluator(s, (id) => actuals.get(id) ?? null, (id) => exercises.get(id)?.pr_weight ?? null)
  )
  mutate(
    [
      ...weekNumbers(sheet.weeks, from, to).map(([id, week_number]) => update('weeks', id, { week_number })),
      ...[...patches].map(([id, patch]) => update('session_blocks', id, patch)),
    ],
    { undo: true }
  )
}

export function deleteWeek(sheet: Sheet, index: number) {
  const ops: Op[] = [remove('weeks', [sheet.weeks[index].id])]
  for (const w of sheet.weeks.slice(index + 1)) ops.push(update('weeks', w.id, { week_number: w.week_number - 1 }))
  for (const row of sheet.rows) {
    row.cells.forEach((block, w) => {
      if (!block || w === index) return
      const formulas = Object.fromEntries(
        Object.entries(block.formulas ?? {}).map(([k, f]) => [k, dropWeek(f, index + 1)])
      )
      if (JSON.stringify(formulas) !== JSON.stringify(block.formulas ?? {})) {
        ops.push(update('session_blocks', block.id, { formulas }))
      }
    })
  }
  mutate(ops)
}

// --- Seances (sur toutes les semaines) ---

const sessionsOf = (slot: SheetSlot) => slot.sessions.filter((s) => s != null)

export function addSlot(sheet: Sheet, name: string, day: number | null) {
  const slot_key = uid()
  const order_index = Math.max(-1, ...sheet.weeks.flatMap((w) => w.sessions.map((s) => s.order_index))) + 1
  mutate(
    [insert('sessions', sheet.weeks.map((w) => makeSession(w.id, { slot_key, name, day_of_week: day, order_index })))],
    { undo: true }
  )
}

export const updateSlot = (slot: SheetSlot, patch: { name?: string; day_of_week?: number | null }) =>
  mutate(sessionsOf(slot).map((s) => update('sessions', s.id, patch)), { undo: true })

export const deleteSlot = (slot: SheetSlot) => mutate([remove('sessions', sessionsOf(slot).map((s) => s.id))])

export function duplicateSlot(sheet: Sheet, slot: SheetSlot, name: string) {
  const slot_key = uid()
  const map = new Map(slot.rows.map((r) => [r.key, uid()]))
  const order_index = Math.max(-1, ...sheet.weeks.flatMap((w) => w.sessions.map((s) => s.order_index))) + 1
  const sessions: Session[] = []
  const blocks: SessionBlock[] = []
  slot.sessions.forEach((source, w) => {
    if (!source) return
    const session = makeSession(sheet.weeks[w].id, { slot_key, name, day_of_week: null, order_index })
    sessions.push(session)
    for (const row of slot.rows) {
      const block = row.cells[w]
      if (!block) continue
      const formulas = Object.fromEntries(Object.entries(block.formulas ?? {}).map(([k, f]) => [k, remapRows(f, map)]))
      blocks.push(cloneBlock(block, session.id, { row_key: map.get(row.key)!, formulas }))
    }
  })
  mutate([insert('sessions', sessions), ...(blocks.length ? [insert('session_blocks', blocks)] : [])], { undo: true })
}

// Recopie une seance dans la semaine suivante. Ce qui y etait prevu pour les memes
// lignes est remplace ; la semaine ou la seance est creee si elle manque.
export function duplicateSession(sheet: Sheet, slot: SheetSlot, week: number, evaluator: Evaluator, exact: boolean) {
  const source = slot.sessions[week]
  if (!source) return
  const ops: Op[] = []
  let weekId = sheet.weeks[week + 1]?.id
  if (!weekId) {
    const added = makeWeek(sheet.phase.id, Math.max(...sheet.weeks.map((w) => w.week_number)) + 1, false)
    ops.push(insert('weeks', [added]))
    weekId = added.id
  }
  let sessionId = slot.sessions[week + 1]?.id
  if (!sessionId) {
    const added = makeSession(weekId, { ...source, slot_key: slot.key })
    ops.push(insert('sessions', [added]))
    sessionId = added.id
  }
  const added: SessionBlock[] = []
  for (const { rowKey, source: block, target, copy } of nextWeekBlocks(slot, week, evaluator, exact)) {
    if (target) ops.push(update('session_blocks', target.id, copy))
    else added.push(cloneBlock(block, sessionId, { ...copy, row_key: rowKey }))
  }
  if (added.length) ops.push(insert('session_blocks', added))
  mutate(ops, { undo: true })
}

export function moveSlot(sheet: Sheet, slot: SheetSlot, delta: -1 | 1) {
  const slots = [...sheet.slots]
  const at = slots.indexOf(slot)
  if (!slots[at + delta]) return
  slots.splice(at, 1)
  slots.splice(at + delta, 0, slot)
  mutate(
    slots.flatMap((s, i) =>
      sessionsOf(s).filter((x) => x.order_index !== i).map((x) => update('sessions', x.id, { order_index: i }))
    ),
    { undo: true }
  )
}

// --- Lignes ---

export function addRow(sheet: Sheet, slot: SheetSlot, exercise: Exercise) {
  const row_key = uid()
  const order_index = Math.max(-1, ...slot.rows.flatMap((r) => r.cells.map((c) => c?.order_index ?? -1))) + 1
  let first = true
  const blocks = slot.sessions.flatMap((session, w): SessionBlock[] => {
    if (!session) return []
    const formulas: SessionBlock['formulas'] = first
      ? {}
      : sheet.weeks[w].is_deload ? { ...DELOAD_FORMULAS } : { kg: '=prec', reps: '=prec', sets: '=prec' }
    first = false
    const cardio = exercise.primary_muscle_group === 'Cardio'
    return [{
      id: uid(), session_id: session.id, row_key, exercise_id: exercise.id, alternatives: [], order_index,
      sets: exercise.default_sets ?? 3, reps: exercise.default_reps ?? 10, weight: exercise.default_weight,
      weight_mode: 'fixed', weight_pct: null, set_overrides: null, set_reps_overrides: null, set_intensity: null,
      rest_seconds: exercise.default_rest_seconds ?? 180, no_sets_mode: cardio, duration_minutes: cardio ? 10 : null,
      formulas: cardio ? {} : formulas, superset_group_id: null, is_accessory: false, created_at: now(),
    }]
  })
  if (blocks.length) mutate([insert('session_blocks', blocks)], { undo: true })
  return row_key
}

// Recree la cellule manquante d'une ligne dans une semaine.
export function fillCell(sheet: Sheet, row: SheetRow, week: number) {
  const session = sheet.slots.find((s) => s.key === row.slotKey)?.sessions[week]
  const near = [...row.cells.slice(0, week)].reverse().find((c) => c) ?? row.cells.find((c) => c)
  if (!session || !near) return
  const hasPrevious = row.cells.slice(0, week).some((c) => c)
  mutate(
    [insert('session_blocks', [cloneBlock(near, session.id, {
      row_key: row.key, ...(hasPrevious ? linked(near, sheet.weeks[week].is_deload) : {}),
    })])],
    { undo: true }
  )
}

const blocksOf = (row: SheetRow) => row.cells.filter((c) => c != null)

export const deleteRow = (row: SheetRow) => mutate([remove('session_blocks', blocksOf(row).map((b) => b.id))])
export const deleteCell = (block: SessionBlock) => mutate([remove('session_blocks', [block.id])])

export function moveRow(slot: SheetSlot, row: SheetRow, delta: -1 | 1) {
  const rows = [...slot.rows]
  const at = rows.indexOf(row)
  if (!rows[at + delta]) return
  rows.splice(at, 1)
  rows.splice(at + delta, 0, row)
  mutate(
    rows.flatMap((r, i) =>
      blocksOf(r).filter((b) => b.order_index !== i).map((b) => update('session_blocks', b.id, { order_index: i }))
    ),
    { undo: true }
  )
}

// Change l'exercice d'une ligne. Les semaines deja realisees gardent l'ancien,
// sinon leurs perfs changeraient d'exercice : la suite devient une autre ligne.
export function replaceExercise(row: SheetRow, exercise: Exercise) {
  const { doneByBlock } = selectLookup(getState().tables)
  const blocks = blocksOf(row)
  const open = blocks.filter((b) => !doneByBlock.has(b.id))
  if (!open.length) return
  if (open.length === blocks.length) {
    mutate(open.map((b) => update('session_blocks', b.id, { exercise_id: exercise.id })), { undo: true })
    return
  }
  const row_key = uid()
  mutate(
    open.map((b, i) =>
      update('session_blocks', b.id, {
        exercise_id: exercise.id, row_key,
        // La premiere semaine de la nouvelle ligne n'a plus de precedent.
        ...(i === 0 ? { formulas: {} } : {}),
      })
    ),
    { undo: true }
  )
}

export const updateBlock = (id: string, patch: Partial<SessionBlock>) =>
  mutate([update('session_blocks', id, patch)], { undo: true })
export const updateRow = (row: SheetRow, patch: Partial<SessionBlock>) =>
  mutate(blocksOf(row).map((b) => update('session_blocks', b.id, patch)), { undo: true })

// Recopie une formule ou une valeur vers toutes les semaines suivantes.
export function fillRight(sheet: Sheet, row: SheetRow, week: number, patchFor: (b: SessionBlock) => Partial<SessionBlock>) {
  const ops: Op[] = []
  for (let w = week + 1; w < sheet.weeks.length; w++) {
    const block = row.cells[w]
    // Les decharges ont leur propre regle.
    if (block && !sheet.weeks[w].is_deload) ops.push(update('session_blocks', block.id, patchFor(block)))
  }
  mutate(ops, { undo: true })
  return ops.length
}

// Plusieurs cellules d'un coup, annulables ensemble.
export const patchBlocks = (patches: [string, Partial<SessionBlock>][]) =>
  mutate(patches.map(([id, patch]) => update('session_blocks', id, patch)), { undo: true })

export function copyField(source: SessionBlock, field: PlanField, target: SessionBlock): Partial<SessionBlock> {
  const formulas = { ...target.formulas }
  if (source.formulas?.[field]) formulas[field] = source.formulas[field]
  else delete formulas[field]
  if (field === 'sets') return { formulas, sets: source.sets }
  if (field === 'reps') return { formulas, reps: source.reps, set_reps_overrides: source.set_reps_overrides }
  return {
    formulas, weight: source.weight, weight_mode: source.weight_mode, weight_pct: source.weight_pct,
    set_overrides: source.set_overrides,
  }
}

// --- Entrainement ---

export function ensureLog(sessionId: string, date: string, gymId: string | null): WorkoutLog {
  const { workout_logs } = getState().tables
  const user = currentUserId()
  const existing = workout_logs.find((l) => l.session_id === sessionId && l.performed_on === date && l.user_id === user)
  if (existing) return existing
  const log: WorkoutLog = {
    id: uid(), user_id: user, session_id: sessionId, gym_id: gymId, performed_on: date,
    duration_seconds: null, intensity_rating: null, duration_rating: null, relevance_rating: null,
    created_at: now(), updated_at: now(),
  }
  mutate([insert('workout_logs', [log])])
  return log
}

export function saveSet(log: WorkoutLog, blockId: string, index: number, patch: Partial<SetLog>) {
  const existing = getState().tables.set_logs.find(
    (s) => s.workout_log_id === log.id && s.session_block_id === blockId && s.set_index === index
  )
  if (existing) return mutate([update('set_logs', existing.id, patch)])
  mutate([
    insert('set_logs', [{
      id: uid(), workout_log_id: log.id, session_block_id: blockId, set_index: index,
      actual_reps: null, actual_weight: null, planned_reps: null, planned_weight: null, planned_ref_weight: null,
      actual_rpe: null, exercise_id: null, completed: false, comment: null, created_at: now(), updated_at: now(), ...patch,
    }]),
  ])
}

export interface SessionRow {
  blockId: string
  exerciseId: string | null // remplacant ou option, null = l'exercice principal
  exerciseChanged: boolean // sinon les series deja notees gardent le leur
  sets: ({ reps: number | null; kg: number | null } & Pick<SetLog, 'planned_reps' | 'planned_weight' | 'planned_ref_weight'>)[]
}

// Enregistre une seance d'un coup, apres coup. Une ligne sans serie efface ce
// qui etait note ; les lignes absentes de `rows` ne bougent pas.
export function saveSession({ sessionId, logId, date, gymId, rows }: {
  sessionId: string; logId: string | null; date: string; gymId: string | null; rows: SessionRow[]
}) {
  const { workout_logs, set_logs } = getState().tables
  const user = currentUserId()
  const ops: Op[] = []
  const existing = workout_logs.find((l) => l.id === logId)
  let log = existing
  // Une seance ouverte ce jour-la mais jamais remplie : elle gene ou elle sert.
  const empty = workout_logs.find((l) => l.id !== logId && l.session_id === sessionId && l.performed_on === date && l.user_id === user)
  if (existing) {
    if (empty) ops.push(remove('workout_logs', [empty.id]))
    if (existing.performed_on !== date || existing.gym_id !== gymId) ops.push(update('workout_logs', existing.id, { performed_on: date, gym_id: gymId }))
  } else if (empty) {
    log = empty
    ops.push(update('workout_logs', empty.id, { gym_id: gymId }))
  } else {
    log = {
      id: uid(), user_id: user, session_id: sessionId, gym_id: gymId, performed_on: date,
      duration_seconds: null, intensity_rating: null, duration_rating: null, relevance_rating: null, created_at: now(), updated_at: now(),
    }
    ops.push(insert('workout_logs', [log]))
  }
  const added: SetLog[] = []
  const gone: string[] = []
  for (const row of rows) {
    const known = set_logs.filter((s) => s.workout_log_id === log!.id && s.session_block_id === row.blockId)
    gone.push(...known.filter((s) => s.set_index >= row.sets.length).map((s) => s.id))
    row.sets.forEach(({ reps, kg, ...planned }, i) => {
      const old = known.find((s) => s.set_index === i)
      const done = { actual_reps: reps, actual_weight: kg, completed: true }
      // L'objectif fige le jour de la seance reste celui d'origine.
      if (old?.completed && !row.exerciseChanged) ops.push(update('set_logs', old.id, done))
      else if (old) ops.push(update('set_logs', old.id, { ...done, ...planned, exercise_id: row.exerciseId }))
      else {
        added.push({
          id: uid(), workout_log_id: log!.id, session_block_id: row.blockId, set_index: i, ...done, ...planned,
          actual_rpe: null, exercise_id: row.exerciseId, comment: null, created_at: now(), updated_at: now(),
        })
      }
    })
  }
  if (gone.length) ops.push(remove('set_logs', gone))
  if (added.length) ops.push(insert('set_logs', added))
  if (ops.length) mutate(ops)
}

export const updateLog = (id: string, patch: Partial<WorkoutLog>) => mutate([update('workout_logs', id, patch)])
export const deleteLog = (id: string) => mutate([remove('workout_logs', [id])])
export const deleteSets = (ids: string[]) => mutate(removeSets(getState().tables, ids))

// --- Poids de corps ---

// Le profil garde toujours la pesee la plus recente.
function withProfileWeight(weights: BodyWeight[]): Op[] {
  const profile = getState().tables.profiles[0]
  const latest = [...weights].sort((a, b) => b.measured_on.localeCompare(a.measured_on))[0]
  return profile && latest && profile.weight_kg !== latest.weight_kg
    ? [update('profiles', profile.id, { weight_kg: latest.weight_kg })]
    : []
}

export function saveBodyWeight(date: string, kg: number) {
  const { body_weights } = getState().tables
  const existing = body_weights.find((w) => w.measured_on === date)
  const row: BodyWeight = existing
    ? { ...existing, weight_kg: kg }
    : { id: uid(), user_id: currentUserId(), measured_on: date, weight_kg: kg, created_at: now() }
  mutate([
    existing ? update('body_weights', existing.id, { weight_kg: kg }) : insert('body_weights', [row]),
    ...withProfileWeight([...body_weights.filter((w) => w !== existing), row]),
  ])
}

export function deleteBodyWeight(id: string) {
  const rest = getState().tables.body_weights.filter((w) => w.id !== id)
  mutate([remove('body_weights', [id]), ...withProfileWeight(rest)])
}

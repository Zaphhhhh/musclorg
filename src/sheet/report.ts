import { setScore } from '../lib/history'
import { logRefWeight } from '../lib/gyms'
import type { Lookup } from '../store/hooks'
import type { SetLog } from '../types/workoutLog'
import type { Evaluator } from './evaluate'
import type { Sheet, SheetRow } from './model'

export interface Best { kg: number | null; reps: number | null; score: number | null; week: number }

export interface ReportRow {
  row: SheetRow
  exerciseId: string
  start: Best | null
  end: Best | null
  planned: Best | null // ce que le cycle visait la semaine de `end`
  gain: number | null // evolution de la meilleure serie, 0.05 = +5 %
  done: number
  met: number
  total: number
}

export interface Report {
  sessions: { done: number; total: number }
  sets: { done: number; total: number }
  met: { done: number; total: number } // exercices a l'objectif, parmi ceux faits
  volume: number // kg x reps, dans l'unite du programme
  rows: ReportRow[]
}

const bestOf = (sets: { kg: number | null; reps: number | null }[], week: number): Best | null =>
  sets.reduce<Best | null>((best, s) => {
    const score = setScore(s.kg, s.reps)
    return !best || (score ?? 0) > (best.score ?? 0) ? { ...s, score, week } : best
  }, null)

// Prevu contre reel sur un cycle entier.
export function cycleReport(
  sheet: Sheet, ev: Evaluator,
  lookup: Pick<Lookup, 'exercises' | 'doneByBlock' | 'logs' | 'variantOf' | 'exerciseOfSet' | 'bodyWeightAt'>
): Report {
  const report: Report = {
    sessions: { done: 0, total: 0 }, sets: { done: 0, total: 0 }, met: { done: 0, total: 0 }, volume: 0, rows: [],
  }
  const doneSessions = new Set<string>()
  for (const slot of sheet.slots) {
    for (const s of slot.sessions) if (s && slot.rows.some((r) => r.cells.some((c) => c?.session_id === s.id))) report.sessions.total++
  }

  const refOf = (s: SetLog, exerciseId: string) => {
    const log = lookup.logs.get(s.workout_log_id)
    const kg = logRefWeight(s, lookup.variantOf(exerciseId, log?.gym_id))
    const body = log && lookup.exercises.get(exerciseId)?.uses_bodyweight ? lookup.bodyWeightAt(log.performed_on) : null
    return { kg: body == null ? kg : body + (kg ?? 0), reps: s.actual_reps }
  }

  for (const row of sheet.rows) {
    const line: ReportRow = { row, exerciseId: row.exerciseId, start: null, end: null, planned: null, gain: null, done: 0, met: 0, total: 0 }
    let tracked = false
    row.cells.forEach((block, week) => {
      if (!block) return
      const done = lookup.doneByBlock.get(block.id) ?? []
      if (done.length) doneSessions.add(block.session_id)
      if (block.no_sets_mode) return
      tracked = true
      const planned = ev.plannedSets(row.key, week)
      line.total++
      report.sets.total += planned.length
      report.sets.done += done.length
      for (const s of done) {
        const { kg, reps } = refOf(s, lookup.exerciseOfSet(s))
        report.volume += (kg ?? 0) * (reps ?? 0)
      }
      const own = done.filter((s) => lookup.exerciseOfSet(s) === block.exercise_id)
      if (!own.length) return
      line.done++
      if (own.length >= planned.length && own.every((s) => (s.actual_reps ?? 0) >= (s.planned_reps ?? 0) && (s.actual_weight ?? 0) >= (s.planned_weight ?? 0))) line.met++
      if (sheet.weeks[week].is_deload) return
      const best = bestOf(own.map((s) => refOf(s, block.exercise_id)), week)
      line.exerciseId = block.exercise_id
      line.start ??= best
      line.end = best
      // L'objectif fige le jour de la seance, pas celui d'une formule recalculee depuis.
      const body = lookup.exercises.get(block.exercise_id)?.uses_bodyweight ? (lookup.bodyWeightAt(lookup.logs.get(own[0].workout_log_id)?.performed_on ?? '') ?? 0) : 0
      line.planned = bestOf(
        own.flatMap((s) => (s.planned_reps == null ? [] : [{ kg: s.planned_ref_weight == null ? (body || null) : s.planned_ref_weight + body, reps: s.planned_reps }])), week
      )
    })
    if (!tracked) continue
    if (line.start?.score && line.end?.score && line.end.week !== line.start.week) line.gain = line.end.score / line.start.score - 1
    report.met.done += line.met
    report.met.total += line.done
    report.rows.push(line)
  }
  report.sessions.done = doneSessions.size
  return report
}

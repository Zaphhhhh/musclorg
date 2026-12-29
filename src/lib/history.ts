import type { Lookup } from '../store/hooks'
import type { SetLog } from '../types/workoutLog'
import { estimate1RM, logRefWeight } from './gyms'
import { toISO, fromISO } from './format'

export type Measure = 'top' | 'rm' | 'volume'

export interface Outing {
  logId: string
  date: string
  gymId: string | null
  sessionId: string
  sets: SetLog[]
  // Charges reelles, et les memes ramenees a l'unite du programme
  raw: Record<Measure, number | null>
  ref: Record<Measure, number | null>
}

function measure(sets: { kg: number | null; reps: number | null }[]): Record<Measure, number | null> {
  const loaded = sets.filter((s): s is { kg: number; reps: number | null } => s.kg != null)
  const rms = loaded.map((s) => estimate1RM(s.kg, s.reps)).filter((v) => v != null)
  return {
    top: loaded.length ? Math.max(...loaded.map((s) => s.kg)) : null,
    rm: rms.length ? Math.max(...rms) : null,
    volume: loaded.length ? loaded.reduce((n, s) => n + s.kg * (s.reps ?? 0), 0) : null,
  }
}

// Une entree par seance ou l'exercice a ete fait, de la plus ancienne a la plus recente.
export function outingsOf(exerciseId: string, lookup: Lookup): Outing[] {
  const out: Outing[] = []
  for (const log of lookup.logs.values()) {
    const sets = (lookup.setsByLog.get(log.id) ?? [])
      .filter((s) => s.completed && s.actual_weight != null && lookup.exerciseOf.get(s.session_block_id) === exerciseId)
      .sort((a, b) => a.created_at.localeCompare(b.created_at) || a.set_index - b.set_index)
    if (!sets.length) continue
    const variant = lookup.variantOf(exerciseId, log.gym_id)
    out.push({
      logId: log.id, date: log.performed_on, gymId: log.gym_id, sessionId: log.session_id, sets,
      raw: measure(sets.map((s) => ({ kg: s.actual_weight, reps: s.actual_reps }))),
      ref: measure(sets.map((s) => ({ kg: logRefWeight(s, variant), reps: s.actual_reps }))),
    })
  }
  return out.sort((a, b) => a.date.localeCompare(b.date))
}

export function mondayOf(iso: string): string {
  const d = fromISO(iso)
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7))
  return toISO(d)
}

// Series validees par semaine calendaire, semaines vides comprises.
export function weeklySets(lookup: Lookup, group: string, weeks: number, today: string): { week: string; sets: number }[] {
  const start = fromISO(mondayOf(today))
  const list = Array.from({ length: weeks }, (_, i) => {
    const d = new Date(start)
    d.setDate(d.getDate() - 7 * (weeks - 1 - i))
    return { week: toISO(d), sets: 0 }
  })
  const byWeek = new Map(list.map((w) => [w.week, w]))
  for (const log of lookup.logs.values()) {
    const week = byWeek.get(mondayOf(log.performed_on))
    if (!week) continue
    for (const s of lookup.setsByLog.get(log.id) ?? []) {
      const exercise = lookup.exercises.get(lookup.exerciseOf.get(s.session_block_id) ?? '')
      if (!s.completed || !exercise?.counts_in_volume) continue
      if (!group || exercise.primary_muscle_group === group) week.sets += 1
      else if ((exercise.secondary_muscle_groups as string[]).includes(group)) week.sets += 0.5
    }
  }
  return list
}

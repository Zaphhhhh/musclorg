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
  // Meilleure serie en un seul nombre, pour comparer deux seances entre elles
  score: number | null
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

// Charge et reps ramenees a un nombre comparable, meme sur les longues series ou
// un vrai 1RM ne veut rien dire.
export const setScore = (kg: number | null, reps: number | null) => (kg != null && kg > 0 && reps ? kg * (1 + Math.min(reps, 30) / 30) : null)

// Une entree par seance ou l'exercice a ete fait, de la plus ancienne a la plus recente.
export function outingsOf(exerciseId: string, lookup: Lookup): Outing[] {
  const out: Outing[] = []
  const heavy = lookup.exercises.get(exerciseId)?.uses_bodyweight ?? false
  for (const log of lookup.logs.values()) {
    const sets = (lookup.setsByLog.get(log.id) ?? [])
      .filter((s) => s.completed && (s.actual_weight != null || (heavy && s.actual_reps != null)) && lookup.exerciseOfSet(s) === exerciseId)
      .sort((a, b) => a.created_at.localeCompare(b.created_at) || a.set_index - b.set_index)
    if (!sets.length) continue
    const variant = lookup.variantOf(exerciseId, log.gym_id)
    // Tractions et dips : la charge soulevee est le poids du corps plus le lest.
    const body = heavy ? lookup.bodyWeightAt(log.performed_on) : null
    const total = (kg: number | null) => (body == null ? kg : body + (kg ?? 0))
    const ref = sets.map((s) => ({ kg: total(logRefWeight(s, variant)), reps: s.actual_reps }))
    const scores = ref.map((s) => setScore(s.kg, s.reps)).filter((v) => v != null)
    out.push({
      logId: log.id, date: log.performed_on, gymId: log.gym_id, sessionId: log.session_id, sets,
      raw: measure(sets.map((s) => ({ kg: total(s.actual_weight), reps: s.actual_reps }))),
      ref: measure(ref),
      score: scores.length ? Math.max(...scores) : null,
    })
  }
  return out.sort((a, b) => a.date.localeCompare(b.date))
}

export function mondayOf(iso: string): string {
  const d = fromISO(iso)
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7))
  return toISO(d)
}

export interface RecentOuting {
  key: string
  date: string
  gymId: string | null
  sessionId: string
  sets: SetLog[]
}

// Ce qui a ete fait sur un exercice avant cette date, sur les `weeks` dernieres
// semaines ou il apparait (plus la semaine en cours). Les semaines sans cet exercice ne comptent pas :
// au retour de vacances on retrouve bien ses deux dernieres semaines d'entrainement.
export function recentOutings(block: { id: string; exercise_id: string; row_key: string }, date: string, lookup: Lookup, weeks = 2): RecentOuting[] {
  const all: RecentOuting[] = []
  for (const log of lookup.logs.values()) {
    if (log.performed_on >= date) continue
    const byBlock = new Map<string, SetLog[]>()
    for (const s of lookup.setsByLog.get(log.id) ?? []) {
      if (!s.completed || lookup.exerciseOfSet(s) !== block.exercise_id) continue
      byBlock.set(s.session_block_id, [...(byBlock.get(s.session_block_id) ?? []), s])
    }
    // Exercice present deux fois dans la seance (lourd puis leger) : on
    // compare a la meme ligne si elle a ete faite.
    const same = [...byBlock].filter(([id]) => lookup.rowOf.get(id) === block.row_key)
    for (const [id, sets] of same.length ? same : byBlock) {
      all.push({
        key: `${log.id}:${id}`, date: log.performed_on, gymId: log.gym_id, sessionId: log.session_id,
        sets: sets.sort((a, b) => a.set_index - b.set_index),
      })
    }
  }
  all.sort((a, b) => b.date.localeCompare(a.date))
  const thisWeek = mondayOf(date)
  const kept = [...new Set(all.map((o) => mondayOf(o.date)))].filter((w) => w !== thisWeek).slice(0, weeks)
  return all.filter((o) => mondayOf(o.date) === thisWeek || kept.includes(mondayOf(o.date)))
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
      const exercise = lookup.exercises.get(lookup.exerciseOfSet(s))
      if (!s.completed || !exercise?.counts_in_volume) continue
      if (!group || exercise.primary_muscle_group === group) week.sets += 1
      else if ((exercise.secondary_muscle_groups as string[]).includes(group)) week.sets += 0.5
    }
  }
  return list
}

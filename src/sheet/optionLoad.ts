import { round } from '../lib/format'
import { logRefWeight } from '../lib/gyms'
import { recentOutings } from '../lib/history'
import { optionsOf } from '../lib/options'
import type { Lookup } from '../store/select'
import type { Evaluator, PlannedSet } from './evaluate'
import type { Sheet, SheetRow } from './model'

// Series prevues pour une option : les reps du programme, et sa propre charge.
// Derniere fois reussie : + le pas de l'option. Sinon la meme charge.
// `ahead` : seances normales encore a faire d'ici la, supposees reussies.
// kg null : jamais faite, ou option sans progression.
export function optionSets({ sheet, evaluator, lookup, row, week, exerciseId, date, ahead = 0 }: {
  sheet: Sheet; evaluator: Evaluator; lookup: Lookup; row: SheetRow; week: number; exerciseId: string; date: string; ahead?: number
}): PlannedSet[] {
  const block = row.cells[week]
  const planned = evaluator.plannedSets(row.key, week)
  const step = block && optionsOf(block).find((a) => a.exercise_id === exerciseId)?.step_kg
  // Une decharge n'est pas une base de progression.
  const last = step == null ? undefined
    : recentOutings({ ...block!, exercise_id: exerciseId }, date, lookup, Infinity).find((o) => !lookup.deloads.has(o.sessionId))
  if (step == null || !last) return planned.map((s) => ({ ...s, kg: null }))

  const variant = lookup.variantOf(exerciseId, last.gymId)
  const success = last.sets.length >= plannedCount(sheet, evaluator, last.sets[0].session_block_id, planned.length) &&
    last.sets.every((s) => (s.actual_reps ?? 0) >= (s.planned_reps ?? 0))
  const gains = (success ? 1 : 0) + ahead
  return planned.map((s, i) => {
    const base = logRefWeight(last.sets.find((x) => x.set_index === i) ?? last.sets[last.sets.length - 1], variant)
    if (base == null) return { ...s, kg: null }
    if (!sheet.weeks[week].is_deload) return { ...s, kg: base + gains * step }
    // Comme le programme : 80 % de la derniere semaine normale.
    const before = base + (ahead ? gains - 1 : 0) * step
    return { ...s, kg: round(before * 0.8, step || 2.5) }
  })
}

// Combien de series etaient prevues ce jour-la (inconnu dans un autre cycle).
function plannedCount(sheet: Sheet, evaluator: Evaluator, blockId: string, fallback: number): number {
  for (const row of sheet.rows) {
    const week = row.cells.findIndex((c) => c?.id === blockId)
    if (week >= 0) return evaluator.plannedSets(row.key, week).length
  }
  return fallback
}

// Pour le tableur : combien de seances normales restent avant cette semaine.
// null si elle est deja faite ou depassee.
export function sessionsAhead(sheet: Sheet, row: SheetRow, week: number, isDone: (blockId: string) => boolean): number | null {
  const last = row.cells.findLastIndex((c) => c != null && isDone(c.id))
  if (week <= last) return null
  return row.cells.filter((c, w) => c && w > last && w < week && !sheet.weeks[w].is_deload).length
}

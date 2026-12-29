import type { Exercise } from '../types/exercise'
import type { SessionBlock } from '../types/program'
import { round } from '../lib/format'
import type { Actual, Evaluator } from './evaluate'
import type { Sheet, SheetRow } from './model'
import type { Patches } from './progression'

// Sortir d'une stagnation : alleger la suite d'un exercice dans le cycle.

export type Relief = 'deload' | 'lower'

const fixed = (block: SessionBlock, sets: number[]): Partial<SessionBlock> => {
  const { kg: _kg, ...formulas } = block.formulas ?? {}
  const same = sets.every((v) => v === sets[0])
  return {
    formulas, weight: Math.max(...sets), weight_mode: 'fixed', weight_pct: null,
    set_overrides: same ? null : sets.map((value) => ({ mode: 'fixed' as const, value })),
  }
}

// Decharge : la prochaine seance a 80 %, puis reprise a la derniere charge.
// Baisse : la prochaine a 90 %, et tout ce qui suit descend d'autant.
export function reliefPatches(
  sheet: Sheet, ev: Evaluator, row: SheetRow, kind: Relief,
  actualOf: (blockId: string) => Actual | null, exercise: Exercise, bodyWeight: number | null
): Patches | null {
  let last = -1
  row.cells.forEach((b, w) => {
    if (b && !sheet.weeks[w].is_deload && b.exercise_id === exercise.id && actualOf(b.id)?.kg != null) last = w
  })
  if (last < 0) return null
  const reached = actualOf(row.cells[last]!.id)!.kg!
  const open = row.cells.flatMap((b, w) =>
    b && w > last && !sheet.weeks[w].is_deload && b.exercise_id === exercise.id && !b.no_sets_mode && !actualOf(b.id) ? [w] : []
  )
  if (!open.length) return null

  const body = exercise.uses_bodyweight ? (bodyWeight ?? 0) : 0
  const target = round((reached + body) * (kind === 'deload' ? 0.8 : 0.9) - body, 2.5)
  if (target <= 0) return null

  // Garde l'ecart entre series (100/90/90) en partant de ce qui etait prevu.
  const shape = (week: number, top: number) => {
    const planned = ev.plannedSets(row.key, week).map((s) => s.kg ?? 0)
    const max = Math.max(...planned, 0)
    return planned.length && max > 0 ? planned.map((kg) => (kg === max ? top : round((kg * top) / max, 2.5))) : [top]
  }
  const out: Patches = new Map([[open[0], fixed(row.cells[open[0]]!, shape(open[0], target))]])
  if (kind === 'deload') {
    if (open.length > 1) out.set(open[1], fixed(row.cells[open[1]]!, shape(open[1], reached)))
    return out
  }
  const planned = ev.cell(row.key, open[0], 'kg').value
  const ratio = planned ? target / planned : 1
  for (let week = last + 1; week < row.cells.length; week++) {
    const block = row.cells[week]
    if (!block || week === open[0] || block.exercise_id !== exercise.id || block.no_sets_mode || actualOf(block.id)) continue
    if (block.formulas?.kg) continue // suit deja la semaine d'avant
    const sets = ev.plannedSets(row.key, week).map((s) => s.kg)
    if (sets.length && sets.every((kg) => kg != null)) out.set(week, fixed(block, sets.map((kg) => round(kg * ratio, 2.5))))
  }
  return out
}

import type { PlanField, SessionBlock, Week } from '../types/program'
import { round } from '../lib/format'
import type { Evaluator } from './evaluate'
import { remapWeeks } from './formula'
import { buildSheet, type Sheet, type SheetSlot } from './model'

// Deplacement d'une semaine : la colonne entiere (seances, charges, perfs)
// change de place, les autres se decalent.

const FIELDS: PlanField[] = ['sets', 'reps', 'kg']

function moved<T>(list: T[], from: number, to: number): T[] {
  const out = [...list]
  out.splice(to, 0, ...out.splice(from, 1))
  return out
}

// Nouveaux numeros, dans l'ordre d'envoi : la semaine passe d'abord par un
// numero libre, pour qu'il n'y ait jamais deux fois le meme dans le cycle.
export function weekNumbers(weeks: Pick<Week, 'id' | 'week_number'>[], from: number, to: number): [string, number][] {
  const current = weeks.map((w) => w.week_number)
  const numbers = new Set(current).size === current.length ? current : current.map((_, i) => i + 1)
  const shifted = moved(weeks, from, to).map((w, i): [string, number] => [w.id, numbers[i]])
  const others = from < to ? shifted.slice(from, to) : shifted.slice(to + 1, from + 1).reverse()
  return [[weeks[from].id, Math.max(...current, ...numbers) + 1], ...others, shifted[to]]
}

// Formules a reecrire : S3 suit la semaine visee, prec prend la nouvelle semaine
// precedente. Une cellule qui n'a plus de base (+2,5 en premiere semaine) garde
// la valeur qu'elle avait.
export function moveWeekPatches(
  sheet: Sheet, from: number, to: number, evaluate: (sheet: Sheet) => Evaluator
): Map<string, Partial<SessionBlock>> {
  const before = evaluate(sheet)
  const order = moved(sheet.weeks.map((_, i) => i), from, to)
  const patches = new Map<string, Partial<SessionBlock>>()

  for (const block of sheet.rows.flatMap((r) => r.cells)) {
    if (!block) continue
    const formulas = Object.fromEntries(
      Object.entries(block.formulas ?? {}).map(([k, f]) => [k, remapWeeks(f, (n) => (n >= 1 && n <= order.length ? order.indexOf(n - 1) + 1 : n))])
    )
    if (Object.entries(formulas).some(([k, f]) => f !== block.formulas[k as PlanField])) patches.set(block.id, { formulas })
  }

  for (;;) {
    const next = buildSheet({
      ...sheet.phase,
      weeks: order.map((i) => ({
        ...sheet.weeks[i],
        sessions: sheet.weeks[i].sessions.map((s) => ({
          ...s, session_blocks: s.session_blocks.map((b) => ({ ...b, ...patches.get(b.id) })),
        })),
      })),
    })
    const after = evaluate(next)
    const broken = order.flatMap((old, week) =>
      next.rows.flatMap((row) =>
        FIELDS.filter((f) => row.cells[week]?.formulas?.[f] && after.cell(row.key, week, f).error && !before.cell(row.key, old, f).error)
          .map((field) => ({ row, week, old, field }))
      )
    )
    if (!broken.length) return patches
    // La cause d'abord : les cellules qui en dependent se reparent toutes seules.
    const { row, week, old, field } =
      broken.find((b) => after.cell(b.row.key, b.week, b.field).refs.every((r) => !after.cell(r.row, r.week, r.metric === 'reps' || r.metric === 'sets' ? r.metric : 'kg').error)) ?? broken[0]
    const block = row.cells[week]!
    patches.set(block.id, { ...patches.get(block.id), ...frozen(block, field, before, row.key, old) })
  }
}

// Contenu d'une seance recopie dans la semaine suivante. `exact` : les memes
// valeurs, sinon les formules, qui continuent la progression. `target` est la
// cellule a remplacer, null s'il faut la creer.
export function nextWeekBlocks(slot: SheetSlot, week: number, evaluator: Evaluator, exact: boolean) {
  return slot.rows.flatMap((row) => {
    const block = row.cells[week]
    if (!block) return []
    const { id: _id, session_id: _s, row_key: _r, created_at: _c, ...content } = block
    let copy = content
    for (const field of exact ? FIELDS : []) {
      // Un % du record ne depend d'aucune semaine : la formule reste.
      const { error, refs } = evaluator.cell(row.key, week, field)
      if (!block.formulas?.[field] || error || !refs.length) continue
      copy = { ...copy, ...frozen({ ...block, ...copy }, field, evaluator, row.key, week) }
    }
    return [{ rowKey: row.key, source: block, target: row.cells[week + 1] ?? null, copy }]
  })
}

function frozen(block: SessionBlock, field: PlanField, before: Evaluator, row: string, week: number): Partial<SessionBlock> {
  const formulas = { ...block.formulas }
  delete formulas[field]
  const value = before.cell(row, week, field).value
  if (field === 'sets') return { formulas, sets: value ?? block.sets }
  const planned = before.plannedSets(row, week).map((s) => s[field])
  const varies = planned.some((v) => v !== planned[0])
  if (field === 'reps') {
    return { formulas, reps: planned[0] ?? value ?? block.reps, set_reps_overrides: varies ? planned : null }
  }
  return {
    formulas, weight: value == null ? null : round(value, 0.25), weight_mode: 'fixed', weight_pct: null,
    set_overrides: varies ? planned.map((kg) => (kg == null ? null : { mode: 'fixed' as const, value: kg })) : null,
  }
}

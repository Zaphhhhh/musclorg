import type { PlanField, SessionBlock, SetIntensity } from '../types/program'
import { round } from '../lib/format'
import { compile, FormulaError, type Metric, type Ref } from './formula'
import type { Sheet, SheetRow } from './model'

// Ce qui a vraiment ete fait sur un bloc, charge exprimee dans l'unite du programme.
export interface Actual {
  kg: number | null
  reps: number | null // la serie la plus faible : "toutes les series ont atteint N"
  sets: number
}

export interface CellResult {
  value: number | null
  error?: string
  refs: CellRef[]
}

export interface CellRef {
  row: string
  week: number
  metric: Metric
}

export interface PlannedSet {
  reps: number | null
  kg: number | null
  intensity: SetIntensity | null
}

export interface Evaluator {
  cell(row: string, week: number, field: PlanField): CellResult
  plannedSets(row: string, week: number): PlannedSet[]
}

const compiled = new Map<string, ReturnType<typeof compile>>()
function getCompiled(source: string) {
  let fn = compiled.get(source)
  if (!fn) {
    fn = compile(source)
    if (compiled.size > 2000) compiled.clear()
    compiled.set(source, fn)
  }
  return fn
}

function resolveOverride(o: NonNullable<SessionBlock['set_overrides']>[number], pr: number | null) {
  if (!o) return null
  if (o.mode === 'fixed') return o.value
  return pr == null ? null : (pr * o.value) / 100
}

export function createEvaluator(
  sheet: Sheet,
  actualOf: (blockId: string) => Actual | null,
  prOf: (exerciseId: string) => number | null
): Evaluator {
  const rows = new Map(sheet.rows.map((r) => [r.key, r]))
  const cache = new Map<string, CellResult>()
  const running = new Set<string>()

  function previousWeek(row: SheetRow, week: number): number {
    // Une decharge n'est pas une base de progression : on la saute.
    for (let w = week - 1; w >= 0; w--) if (row.cells[w] && !sheet.weeks[w].is_deload) return w
    for (let w = week - 1; w >= 0; w--) if (row.cells[w]) return w
    throw new FormulaError("Pas de semaine précédente pour cette ligne.")
  }

  function lastOccurrence(row: SheetRow, week: number): [SheetRow, number] {
    const exerciseId = row.cells[week]?.exercise_id ?? row.exerciseId
    const at = sheet.rows.indexOf(row)
    for (let w = week; w >= 0; w--) {
      if (w !== week && sheet.weeks[w].is_deload) continue
      for (let i = w === week ? at - 1 : sheet.rows.length - 1; i >= 0; i--) {
        if (sheet.rows[i].cells[w]?.exercise_id === exerciseId) return [sheet.rows[i], w]
      }
    }
    throw new FormulaError("Cet exercice n'apparaît pas plus tôt dans le cycle.")
  }

  function locate(ref: Ref, from: SheetRow, week: number): [SheetRow, number] {
    const row = ref.row ? rows.get(ref.row) : from
    if (!row) throw new FormulaError("La ligne citée n'existe plus.")
    switch (ref.week.type) {
      case 'same':
        return [row, week]
      case 'prev':
        return [row, previousWeek(row, week)]
      case 'last':
        return lastOccurrence(from, week)
      case 'abs': {
        const n = ref.week.n
        if (n < 1 || n > sheet.weeks.length) throw new FormulaError(`La semaine S${n} n'existe pas.`)
        return [row, n - 1]
      }
    }
  }

  function read(row: SheetRow, week: number, metric: Metric): number {
    if (metric === 'reel' || metric === 'rreps') {
      const block = row.cells[week]
      const actual = block && actualOf(block.id)
      const done = metric === 'reel' ? actual?.kg : actual?.reps
      if (done != null) return done
      // Pas encore fait : on projette en supposant l'objectif atteint.
      return read(row, week, metric === 'reel' ? 'kg' : 'reps')
    }
    const result = cell(row.key, week, metric)
    if (result.error) throw new FormulaError(`Dépend d'une cellule en erreur (L${row.line}, S${week + 1}).`)
    if (result.value == null) throw new FormulaError(`La cellule L${row.line}, S${week + 1} est vide.`)
    return result.value
  }

  function cell(rowKey: string, week: number, field: PlanField): CellResult {
    const id = `${rowKey}|${week}|${field}`
    const hit = cache.get(id)
    if (hit) return hit
    if (running.has(id)) throw new FormulaError('Les cellules tournent en rond.')

    const row = rows.get(rowKey)
    const block = row?.cells[week]
    if (!row || !block) return { value: null, refs: [] }

    const refs: CellRef[] = []
    let result: CellResult
    running.add(id)
    try {
      const formula = block.formulas?.[field]
      if (formula) {
        const raw = getCompiled(formula)({
          ref: (r) => {
            const [target, w] = locate(r, row, week)
            const metric = r.metric ?? field
            refs.push({ row: target.key, week: w, metric })
            return read(target, w, metric)
          },
          pr: () => {
            const pr = prOf(block.exercise_id)
            if (pr == null) throw new FormulaError("Aucun record enregistré pour cet exercice.")
            return pr
          },
        })
        if (!Number.isFinite(raw)) throw new FormulaError('Résultat impossible.')
        const value = field === 'kg' ? raw : Math.max(field === 'sets' ? 0 : 1, Math.round(raw))
        result = { value: field === 'sets' ? Math.min(value, 30) : value, refs }
      } else {
        result = { value: stored(block, field), refs }
      }
    } catch (e) {
      if (!(e instanceof FormulaError)) throw e
      result = { value: null, error: e.message, refs }
    } finally {
      running.delete(id)
    }
    cache.set(id, result)
    return result
  }

  function stored(block: SessionBlock, field: PlanField): number | null {
    if (field === 'sets') return block.sets
    if (field === 'reps') return block.reps
    const pr = prOf(block.exercise_id)
    const heaviest = (block.set_overrides ?? [])
      .slice(0, block.sets)
      .map((o) => resolveOverride(o, pr))
      .filter((v) => v != null)
    if (heaviest.length) return Math.max(...heaviest)
    if (block.weight_mode === 'pct_pr') {
      return pr == null || block.weight_pct == null ? null : (pr * block.weight_pct) / 100
    }
    return block.weight
  }

  function plannedSets(rowKey: string, week: number): PlannedSet[] {
    const block = rows.get(rowKey)?.cells[week]
    if (!block || block.no_sets_mode) return []
    const count = cell(rowKey, week, 'sets').value ?? 0
    const reps = cell(rowKey, week, 'reps').value
    const kg = cell(rowKey, week, 'kg').value
    const pr = prOf(block.exercise_id)
    // Charge de base des series sans surcharge : celle du bloc, pas le maximum.
    const base = block.formulas?.kg
      ? kg
      : block.weight_mode === 'pct_pr'
        ? pr == null || block.weight_pct == null
          ? kg
          : (pr * block.weight_pct) / 100
        : (block.weight ?? kg)
    return Array.from({ length: count }, (_, i) => {
      const own = block.formulas?.kg ? null : resolveOverride(block.set_overrides?.[i] ?? null, pr)
      const value = own ?? base
      return {
        reps: (block.formulas?.reps ? null : block.set_reps_overrides?.[i]) ?? reps,
        kg: value == null ? null : round(value, 0.25),
        intensity: block.set_intensity?.[i] ?? null,
      }
    })
  }

  return { cell, plannedSets }
}

import type { PlanField, SessionBlock, SetIntensity } from '../types/program'
import { round } from '../lib/format'
import { compile, FormulaError, type Metric, type Ref } from './formula'
import type { Sheet, SheetRow } from './model'

// Ce qui a vraiment ete fait sur un bloc, charge exprimee dans l'unite du programme.
export interface Actual {
  kg: number | null
  reps: number | null // la serie la plus faible : "toutes les series ont atteint N"
  rpe?: number | null // la serie la plus dure
  sets: number // 0 : l'exercice a ete remplace ce jour-la
  bySet?: ({ kg: number | null; reps: number | null; rpe?: number | null } | undefined)[] // range par numero de serie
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

  function previousWeek(row: SheetRow, week: number, n: number): number {
    // Une decharge n'est pas une base de progression : on la saute.
    let left = n
    for (let w = week - 1; w >= 0; w--) if (row.cells[w] && !sheet.weeks[w].is_deload && --left === 0) return w
    if (n > 1) throw new FormulaError(`Il n'y a pas ${n} semaines normales avant celle-ci.`)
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
        return [row, previousWeek(row, week, ref.week.n)]
      case 'back':
        if (week < ref.week.n) throw new FormulaError(`Il n'y a pas de semaine S-${ref.week.n} ici.`)
        return [row, week - ref.week.n]
      case 'last':
        return lastOccurrence(from, week)
      case 'abs': {
        const n = ref.week.n
        if (n < 1 || n > sheet.weeks.length) throw new FormulaError(`La semaine S${n} n'existe pas.`)
        return [row, n - 1]
      }
    }
  }

  // Toutes les series prevues faites, chacune a ses reps ?
  function succeeded(row: SheetRow, week: number): number {
    const block = row.cells[week]
    if (!block) throw new FormulaError(`La cellule L${row.line}, S${week + 1} est vide.`)
    const actual = actualOf(block.id)
    if (!actual) return 1
    const planned = plannedSets(row.key, week)
    if (actual.sets < planned.length) return 0
    const reps = (i: number) => (actual.bySet ? actual.bySet[i]?.reps : actual.reps) ?? 0
    return planned.every((p, i) => reps(i) >= (p.reps ?? 0)) ? 1 : 0
  }

  // RPE ressenti. Pas encore fait : on suppose l'effort prevu, ou facile sans
  // cible. Fait sans RPE note : 10, pour ne pas augmenter la charge a l'aveugle.
  function effort(row: SheetRow, week: number, set: number | null): number {
    const block = row.cells[week]
    if (!block) throw new FormulaError(`La cellule L${row.line}, S${week + 1} est vide.`)
    const actual = actualOf(block.id)
    if (actual) return (set == null ? actual.rpe : actual.bySet?.[set - 1]?.rpe) ?? 10
    const aims = (set == null ? (block.set_intensity ?? []).slice(0, block.sets) : [block.set_intensity?.[set - 1]])
      .flatMap((i) => (i ? [i.type === 'rpe' ? i.value : 10 - i.value] : []))
    return aims.length ? Math.max(...aims) : 0
  }

  // `at` : serie en cours de calcul. On ne lit serie par serie que si la
  // source prevoit des valeurs differentes ; sinon une seule valeur suffit.
  function read(row: SheetRow, week: number, metric: Metric, set: number | null = null, at: number | null = null): number {
    if (metric === 'ok') return succeeded(row, week)
    if (metric === 'rpe') return effort(row, week, set)
    if (metric === 'reel' || metric === 'rreps') {
      const block = row.cells[week]
      const actual = block && actualOf(block.id)
      const field = metric === 'reel' ? 'kg' : 'reps'
      const one = set != null ? set - 1 : metric === 'reel' && at != null && varies(row, week, 'kg') ? at : null
      const done = one != null ? (actual?.bySet?.[one]?.[field] ?? actual?.[field]) : actual?.[field]
      if (done != null) return done
      // Pas encore fait : on projette en supposant l'objectif atteint.
      return read(row, week, field, set, at)
    }
    if (metric !== 'sets') {
      const one = set != null ? set - 1 : at != null && varies(row, week, metric) ? at : null
      const own = one == null ? null : setValue(row, week, metric, one)
      if (own != null) return own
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
            return read(target, w, metric, r.set)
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

  const setCount = (row: SheetRow, week: number) => cell(row.key, week, 'sets').value ?? 0
  const setCache = new Map<string, number | null>()

  // Valeur prevue d'une seule serie. Une formule qui part de 100/90/90 donne
  // ainsi 102,5/92,5/92,5 et non trois fois la plus lourde.
  function setValue(row: SheetRow, week: number, field: 'kg' | 'reps', index: number): number | null {
    const block = row.cells[week]
    if (!block) return null
    // Une serie de plus que la source : on prolonge la derniere.
    const i = Math.min(index, Math.max(0, setCount(row, week) - 1))
    const id = `${row.key}|${week}|${field}|${i}`
    if (setCache.has(id)) return setCache.get(id)!
    const whole = cell(row.key, week, field)
    const formula = block.formulas?.[field]
    let value: number | null
    if (!formula) {
      value = field === 'kg' ? storedLoad(block, i, whole.value) : (block.set_reps_overrides?.[i] ?? whole.value)
    } else {
      value = whole.value
      if (!whole.error && !running.has(id)) {
        running.add(id)
        try {
          const raw = getCompiled(formula)({
            ref: (r) => {
              const [target, w] = locate(r, row, week)
              return read(target, w, r.metric ?? field, r.set, i)
            },
            pr: () => prOf(block.exercise_id) ?? 0,
          })
          if (Number.isFinite(raw)) value = field === 'kg' ? raw : Math.max(1, Math.round(raw))
        } catch (e) {
          if (!(e instanceof FormulaError)) throw e
        } finally {
          running.delete(id)
        }
      }
    }
    setCache.set(id, value)
    return value
  }

  function storedLoad(block: SessionBlock, i: number, heaviest: number | null): number | null {
    const pr = prOf(block.exercise_id)
    const own = resolveOverride(block.set_overrides?.[i] ?? null, pr)
    if (own != null) return own
    // Series sans surcharge : la charge de base du bloc, pas le maximum.
    if (block.weight_mode === 'pct_pr') return pr == null || block.weight_pct == null ? heaviest : (pr * block.weight_pct) / 100
    return block.weight ?? heaviest
  }

  function varies(row: SheetRow, week: number, field: 'kg' | 'reps'): boolean {
    const first = setValue(row, week, field, 0)
    for (let i = setCount(row, week) - 1; i > 0; i--) if (setValue(row, week, field, i) !== first) return true
    return false
  }

  function plannedSets(rowKey: string, week: number): PlannedSet[] {
    const row = rows.get(rowKey)
    const block = row?.cells[week]
    if (!row || !block || block.no_sets_mode) return []
    return Array.from({ length: setCount(row, week) }, (_, i) => {
      const kg = setValue(row, week, 'kg', i)
      return {
        reps: setValue(row, week, 'reps', i),
        kg: kg == null ? null : round(kg, 0.25),
        intensity: block.set_intensity?.[i] ?? null,
      }
    })
  }

  return { cell, plannedSets }
}

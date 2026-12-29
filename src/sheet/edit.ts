import type { PlanField, SessionBlock } from '../types/program'
import { fmt, parseNum, round } from '../lib/format'
import { compile, expandShorthand, FormulaError, toDisplay, toStored } from './formula'
import type { Sheet } from './model'

// Passage entre ce qui est tape dans une cellule et ce qui est stocke.

const LIST = /^\d+(?:[.,]\d+)?(?:\s*\/\s*\d+(?:[.,]\d+)?)+$/

const lineOfKey = (sheet: Sheet) => (key: string) => sheet.rows.find((r) => r.key === key)?.line
const keyOfLine = (sheet: Sheet) => (line: number) => sheet.rows[line - 1]?.key

export function cellSource(sheet: Sheet, block: SessionBlock, field: PlanField): string {
  const formula = block.formulas?.[field]
  if (formula) return toDisplay(formula, lineOfKey(sheet))
  if (field === 'sets') return String(block.sets)
  if (field === 'reps') {
    const own = block.set_reps_overrides?.slice(0, block.sets)
    if (own?.some((r) => r != null)) {
      return Array.from({ length: block.sets }, (_, i) => own[i] ?? block.reps).join('/')
    }
    return String(block.reps)
  }
  const own = block.set_overrides?.slice(0, block.sets)
  if (own?.some((o) => o != null)) {
    const base = block.weight_mode === 'pct_pr' ? `${fmt(block.weight_pct)}%` : fmt(block.weight)
    return Array.from({ length: block.sets }, (_, i) => {
      const o = own[i]
      return !o ? base : o.mode === 'fixed' ? fmt(o.value) : `${fmt(o.value)}%`
    }).join('/')
  }
  if (block.weight_mode === 'pct_pr') return block.weight_pct == null ? '' : `=${fmt(block.weight_pct)}%*PR`
  return fmt(block.weight)
}

// Renvoie le patch a appliquer au bloc, ou leve une FormulaError explicite.
export function parseCell(
  sheet: Sheet,
  block: SessionBlock,
  field: PlanField,
  input: string
): Partial<SessionBlock> {
  let raw = input.trim()
  if (field === 'kg') raw = raw.replace(/\s*kg$/i, '')
  const formulas = { ...block.formulas }
  delete formulas[field]

  if (raw === '') {
    if (field !== 'kg') throw new FormulaError('Il faut un nombre ici.')
    return { formulas, weight: null, weight_mode: 'fixed', weight_pct: null, set_overrides: null }
  }

  if (field === 'kg' && /^\d+(?:[.,]\d+)?\s*%$/.test(raw)) raw = `=${raw}*PR`

  if (LIST.test(raw)) {
    if (field === 'sets') throw new FormulaError('Un seul nombre de séries par cellule.')
    const values = raw.split('/').map((v) => parseNum(v)!)
    if (field === 'reps' && values.some((v) => !Number.isInteger(v) || v < 1)) {
      throw new FormulaError('Les reps sont des nombres entiers.')
    }
    const sets = block.formulas?.sets ? {} : { sets: values.length }
    return field === 'kg'
      ? {
          ...sets,
          formulas,
          weight: Math.max(...values),
          weight_mode: 'fixed',
          weight_pct: null,
          set_overrides: values.map((value) => ({ mode: 'fixed' as const, value })),
        }
      : { ...sets, formulas, reps: values[0], set_reps_overrides: values }
  }

  // Ecriture v1 avec des % par serie : relue telle quelle si rien n'a change.
  if (raw === cellSource(sheet, block, field)) return {}

  const number = /^[+-]/.test(raw) ? null : parseNum(raw)
  if (number != null) {
    if (field === 'kg') {
      return { formulas, weight: number, weight_mode: 'fixed', weight_pct: null, set_overrides: null }
    }
    if (!Number.isInteger(number) || number < 1 || number > (field === 'sets' ? 30 : 999)) {
      throw new FormulaError(field === 'sets' ? 'Entre 1 et 30 séries.' : 'Il faut un nombre entier de reps.')
    }
    return field === 'sets'
      ? { formulas, sets: number }
      : { formulas, reps: number, set_reps_overrides: null }
  }

  const expanded = expandShorthand(raw)
  if (!expanded.startsWith('=')) throw new FormulaError('Une formule commence par =, + ou −.')
  const stored = toStored(expanded, keyOfLine(sheet))
  compile(stored)
  return {
    formulas: { ...formulas, [field]: stored },
    ...(field === 'kg' ? { weight_mode: 'fixed' as const, weight_pct: null, set_overrides: null } : {}),
    ...(field === 'reps' ? { set_reps_overrides: null } : {}),
  }
}

// Decale les charges ecrites en dur. Formules et % du record suivent tout seuls.
export function shiftLoad(block: SessionBlock, delta: number): Partial<SessionBlock> {
  if (!delta || block.formulas?.kg || block.weight_mode !== 'fixed') return {}
  const shift = (kg: number) => Math.max(0, round(kg + delta, 0.25))
  return {
    weight: block.weight == null ? null : shift(block.weight),
    set_overrides: block.set_overrides?.map((o) => (o?.mode === 'fixed' ? { ...o, value: shift(o.value) } : o)) ?? null,
  }
}

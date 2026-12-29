import { fmt } from '../lib/format'
import type { PhaseWithWeeks, PlanField, SessionBlock } from '../types/program'
import { parseCell } from './edit'
import { FormulaError } from './formula'
import type { Sheet, SheetRow } from './model'

// Traduit les choix de la fenetre "Progression" en formules ordinaires : ce qui
// est ecrit dans les cellules reste lisible et modifiable a la main.

export interface Rule {
  line: number | null // ligne source, null = la ligne elle-meme
  when: string // 'prec', 'prec2', 'S1', 'dern' ou '' (meme semaine)
  read: 'plan' | 'real'
  sign: 1 | -1
  amount: number
  unit: 'abs' | 'pct'
  condition: 'always' | 'success' | 'reps' | 'rpe'
  minReps: number
  maxRpe: number
  otherwise: 'keep' | 'down'
  downPct: number
  every: number // augmente une semaine choisie sur N
}

export interface DoubleRule { from: number; to: number; amount: number }

export type Patches = Map<number, Partial<SessionBlock>>

function refTo(rule: Rule, column: string): string {
  const base = `${rule.when}${rule.line == null ? '' : `L${rule.line}`}`
  if (base === 'prec' && ['réel', 'rreps', 'réussi', 'rpe'].includes(column)) return column
  return column ? `${base}.${column}` : base
}

const source = (rule: Rule, field: PlanField) =>
  refTo(rule, rule.read === 'plan' || field === 'sets' ? '' : field === 'kg' ? 'réel' : 'rreps')

export const holdFormula = (rule: Rule, field: PlanField) => `=${source(rule, field)}`

export function ruleFormula(rule: Rule, field: PlanField): string {
  const from = source(rule, field)
  const next = rule.amount ? `${from}${rule.sign < 0 ? '-' : '+'}${fmt(rule.amount)}${rule.unit === 'pct' ? '%' : ''}` : from
  if (rule.condition === 'always') return `=${next}`
  const test =
    rule.condition === 'success' ? refTo(rule, 'réussi')
      : rule.condition === 'reps' ? `${refTo(rule, 'rreps')}>=${fmt(rule.minReps)}`
        : `ET(${refTo(rule, 'réussi')}; ${refTo(rule, 'rpe')}<=${fmt(rule.maxRpe)})`
  return `=SI(${test}; ${next}; ${rule.otherwise === 'down' ? `${from}-${fmt(rule.downPct)}%` : from})`
}

export function rulePatches(sheet: Sheet, row: SheetRow, field: PlanField, weeks: number[], rule: Rule): Patches {
  const out: Patches = new Map()
  const every = rule.when === 'prec' ? Math.max(1, rule.every) : 1
  weeks.forEach((week, i) => {
    const block = row.cells[week]
    if (!block) return
    const formula = (i + 1) % every === 0 ? ruleFormula(rule, field) : holdFormula(rule, field)
    out.set(week, parseCell(sheet, block, field, formula))
  })
  return out
}

// Double progression : une rep de plus a charge egale, puis on monte la charge
// en revenant au bas de la fourchette.
export function doublePatches(sheet: Sheet, row: SheetRow, weeks: number[], { from, to, amount }: DoubleRule): Patches {
  if (from >= to) throw new FormulaError('Le haut de la fourchette doit dépasser le bas.')
  const out: Patches = new Map()
  for (const week of weeks) {
    const block = row.cells[week]
    if (!block) continue
    const kg = parseCell(sheet, block, 'kg', `=SI(rreps>=${to}; réel+${fmt(amount)}; réel)`)
    const reps = parseCell(sheet, { ...block, ...kg }, 'reps', `=SI(rreps>=${to}; ${from}; MAX(${from}; rreps+1))`)
    out.set(week, { ...kg, ...reps })
  }
  return out
}

// Le meme cycle avec les modifications en place, pour l'apercu.
export function patchedPhase(phase: PhaseWithWeeks, row: SheetRow, patches: Patches): PhaseWithWeeks {
  const byId = new Map([...patches].map(([week, patch]) => [row.cells[week]!.id, patch]))
  return {
    ...phase,
    weeks: phase.weeks.map((w) => ({
      ...w,
      sessions: w.sessions.map((s) => ({
        ...s,
        session_blocks: s.session_blocks.map((b) => (byId.has(b.id) ? { ...b, ...byId.get(b.id) } : b)),
      })),
    })),
  }
}

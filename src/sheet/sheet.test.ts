import { describe, expect, it } from 'vitest'
import type { PhaseWithWeeks, SessionBlock } from '../types/program'
import { createEvaluator, type Actual } from './evaluate'
import { cellSource, parseCell, shiftLoad } from './edit'
import { compile, dropWeek, toDisplay } from './formula'
import { buildSheet } from './model'
import { logRefWeight, toGym, toRef } from '../lib/gyms'

type Input = { kg?: string; reps?: string; sets?: string }

const block = (id: string, session: string, row: string, exercise: string, order: number): SessionBlock => ({
  id, session_id: session, row_key: row, exercise_id: exercise, order_index: order,
  sets: 3, reps: 8, weight: null, weight_mode: 'fixed', weight_pct: null,
  set_overrides: null, set_reps_overrides: null, set_intensity: null, rest_seconds: null,
  no_sets_mode: false, duration_minutes: null, formulas: {}, superset_group_id: null,
  is_accessory: false, created_at: '',
})

// grid[row][week], chaque ligne dans la seance "Push"
function setup(grid: (Input | null)[][], opts: { deload?: number[]; exercises?: string[]; actual?: Record<string, Actual>; pr?: number } = {}) {
  const weeks = grid[0].map((_, w) => ({
    id: `w${w}`, phase_id: 'p', week_number: w + 1, is_deload: opts.deload?.includes(w + 1) ?? false, created_at: '',
    sessions: [{
      id: `s${w}`, week_id: `w${w}`, slot_key: 'push', name: 'Push', day_of_week: null, order_index: 0, created_at: '',
      session_blocks: grid.flatMap((row, r) =>
        row[w] ? [block(`b${r}-${w}`, `s${w}`, `row-${r}`, opts.exercises?.[r] ?? `e${r}`, r)] : []
      ),
    }],
  }))
  const phase = { id: 'p', weeks } as unknown as PhaseWithWeeks
  let sheet = buildSheet(phase)
  grid.forEach((row, r) => row.forEach((input, w) => {
    for (const f of ['sets', 'reps', 'kg'] as const) {
      if (input?.[f] == null) continue
      const b = sheet.rows[r].cells[w]!
      Object.assign(b, parseCell(sheet, b, f, input[f]!))
    }
  }))
  sheet = buildSheet(phase)
  const ev = createEvaluator(sheet, (id) => opts.actual?.[id] ?? null, () => opts.pr ?? null)
  const kg = (r: number, w: number) => ev.cell(`row-${r}`, w - 1, 'kg')
  return { sheet, ev, kg }
}

describe('progressions', () => {
  it('+2,5 par seance s\'enchaine', () => {
    const { kg } = setup([[{ kg: '80' }, { kg: '+2,5' }, { kg: '+2.5' }, { kg: '=prec+2,5' }]])
    expect([1, 2, 3, 4].map((w) => kg(0, w).value)).toEqual([80, 82.5, 85, 87.5])
  })
  it('pourcentages', () => {
    const { kg } = setup([[{ kg: '100' }, { kg: '+5%' }, { kg: '-10%' }, { kg: '=S1*50%' }, { kg: 'x0,9' }]])
    expect(kg(0, 2).value).toBeCloseTo(105)
    expect(kg(0, 3).value).toBeCloseTo(94.5)
    expect(kg(0, 4).value).toBe(50)
    expect(kg(0, 5).value).toBeCloseTo(45)
  })
  it('la semaine suivant une decharge repart de la derniere semaine normale', () => {
    const { kg } = setup([[{ kg: '100' }, { kg: '+2,5' }, { kg: 'x0,8' }, { kg: '+2,5' }]], { deload: [3] })
    expect(kg(0, 3).value).toBe(82)
    expect(kg(0, 4).value).toBe(105)
  })
  it('le reel remplace le prevu quand il existe', () => {
    const grid = [[{ kg: '80' }, { kg: '=réel+2,5' }, { kg: '=réel+2,5' }]]
    expect(setup(grid).kg(0, 3).value).toBe(85)
    const actual = { 'b0-0': { kg: 75, reps: 8, sets: 3 } }
    expect(setup(grid, { actual }).kg(0, 3).value).toBe(80)
  })
  it('double progression', () => {
    const grid = [[{ kg: '80', reps: '8' }, { kg: '=SI(rreps>=prec.reps; réel+2,5; réel)' }]]
    expect(setup(grid, { actual: { 'b0-0': { kg: 80, reps: 8, sets: 3 } } }).kg(0, 2).value).toBe(82.5)
    expect(setup(grid, { actual: { 'b0-0': { kg: 80, reps: 6, sets: 3 } } }).kg(0, 2).value).toBe(80)
  })
  it('PR et raccourci en %', () => {
    const { kg, sheet } = setup([[{ kg: '75%' }, { kg: '=80% PR' }]], { pr: 120 })
    expect(kg(0, 1).value).toBe(90)
    expect(kg(0, 2).value).toBe(96)
    expect(cellSource(sheet, sheet.rows[0].cells[0]!, 'kg')).toBe('=75%*PR')
    expect(setup([[{ kg: '75%' }]]).kg(0, 1).error).toMatch(/record/)
  })
  it('series et reps acceptent aussi des formules', () => {
    const { ev } = setup([[{ reps: '8', sets: '3' }, { reps: '+1', sets: '+1' }]])
    expect(ev.plannedSets('row-0', 1).map((s) => s.reps)).toEqual([9, 9, 9, 9])
  })
})

describe('relations entre lignes', () => {
  it('back-off a 90 % du top set, meme ecrit avant une insertion', () => {
    const { sheet, kg } = setup([[{ kg: '100' }, { kg: '+5' }], [{ kg: '=L1*90%' }, { kg: '=L1*90%' }]])
    expect(kg(1, 2).value).toBeCloseTo(94.5)
    const stored = sheet.rows[1].cells[0]!.formulas.kg!
    expect(stored).toBe('=L{row-0}*90%')
    expect(toDisplay(stored, () => 7)).toBe('=L7*90%')
  })
  it('semaine et ligne combinees', () => {
    const { kg } = setup([[{ kg: '100' }, { kg: '110' }], [{ kg: '50' }, { kg: '=S1L1/2+precL2' }]])
    expect(kg(1, 2).value).toBe(100)
  })
  it('dern suit l\'exercice d\'une ligne a l\'autre', () => {
    const { kg } = setup([[{ kg: '80' }, { kg: '=dern+2,5' }], [{ kg: '=dern+2,5' }, { kg: '=dern+2,5' }]], { exercises: ['dc', 'dc'] })
    expect([kg(0, 1), kg(1, 1), kg(0, 2), kg(1, 2)].map((c) => c.value)).toEqual([80, 82.5, 85, 87.5])
  })
  it('signale une boucle au lieu de planter', () => {
    const { kg } = setup([[{ kg: '=L2' }], [{ kg: '=L1' }]])
    expect(kg(0, 1).error).toBeTruthy()
    expect(kg(0, 1).value).toBeNull()
  })
  it('premiere semaine sans precedent', () => {
    expect(setup([[{ kg: '+2,5' }]]).kg(0, 1).error).toMatch(/précédente/)
  })
  it('suppression d\'une semaine', () => {
    expect(dropWeek('=S1+S3-S2.reps+S10L{ab}', 2)).toBe('=S1+S2-S0.reps+S9L{ab}')
  })
})

describe('saisie', () => {
  it('liste de charges par serie', () => {
    const { ev, sheet } = setup([[{ kg: '100/90/90/80' }]])
    expect(ev.plannedSets('row-0', 0).map((s) => s.kg)).toEqual([100, 90, 90, 80])
    expect(cellSource(sheet, sheet.rows[0].cells[0]!, 'kg')).toBe('100/90/90/80')
  })
  it.each(['=prec+', '=L99', '=foo', '=SI(1;2)', '=(1+2', 'abc', '=1 2', '=S1.truc'])('refuse %s', (input) => {
    const { sheet } = setup([[{}, {}]])
    expect(() => parseCell(sheet, sheet.rows[0].cells[1]!, 'kg', input)).toThrow()
  })
  it('refuse les reps non entieres', () => {
    const { sheet } = setup([[{}]])
    for (const v of ['', '0', '2,5', '8/x']) expect(() => parseCell(sheet, sheet.rows[0].cells[0]!, 'reps', v)).toThrow()
  })
  it('priorites et fonctions', () => {
    const run = (s: string) => compile(s)({ ref: () => 0, pr: () => 0 })
    expect(run('=2+3*4')).toBe(14)
    expect(run('=-2+3')).toBe(1)
    expect(run('=ARRONDI(81;2,5)')).toBe(80)
    expect(run('=MAX(1;2)+MIN(3;4)+MOYENNE(2;4)')).toBe(8)
    expect(run('=100-10%')).toBe(90)
  })
})

describe('nouveau cycle aux charges atteintes', () => {
  it('decale les charges en dur, series comprises', () => {
    const { sheet } = setup([[{ kg: '65/60/60' }]])
    const b = sheet.rows[0].cells[0]!
    const { ev } = (() => {
      Object.assign(b, shiftLoad(b, 5))
      return { ev: createEvaluator(sheet, () => null, () => null) }
    })()
    expect(ev.plannedSets('row-0', 0).map((s) => s.kg)).toEqual([70, 65, 65])
  })
  it('ne touche ni aux formules ni aux % du record', () => {
    const { sheet } = setup([[{ kg: '80' }, { kg: '+2,5' }]])
    expect(shiftLoad(sheet.rows[0].cells[1]!, 5)).toEqual({})
    expect(shiftLoad({ ...sheet.rows[0].cells[0]!, weight_mode: 'pct_pr' }, 5)).toEqual({})
  })
})

describe('equivalences entre salles', () => {
  const machine = { ratio: 0.8, offset_kg: 5, increment: 5 }
  it('convertit et arrondit au pas de la machine', () => {
    expect(toGym(82.5, machine)).toBe(70)
    expect(toGym(82.5, null)).toBe(82.5)
    expect(toRef(69, machine)).toBe(80)
  })
  it('un objectif tenu ne derive pas a cause de l\'arrondi', () => {
    const planned = toGym(82.5, machine)
    expect(logRefWeight({ actual_weight: planned, planned_weight: planned, planned_ref_weight: 82.5 }, machine)).toBe(82.5)
    expect(logRefWeight({ actual_weight: 75, planned_weight: planned, planned_ref_weight: 82.5 }, machine)).toBe(87.5)
  })
})

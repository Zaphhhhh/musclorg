import { describe, expect, it } from 'vitest'
import type { PhaseWithWeeks, SessionBlock } from '../types/program'
import { createEvaluator, type Actual } from './evaluate'
import { cellSource, parseCell, shiftLoad } from './edit'
import { compile, dropWeek, toDisplay } from './formula'
import { buildSheet } from './model'
import { doublePatches, patchedPhase, ruleFormula, rulePatches, type Rule } from './progression'
import { logRefWeight, toGym, toRef } from '../lib/gyms'
import { moveWeekPatches, nextWeekBlocks, weekNumbers } from './weeks'
import { reliefPatches, type Relief } from './relief'
import type { Exercise } from '../types/exercise'

type Input = { kg?: string; reps?: string; sets?: string }

const block = (id: string, session: string, row: string, exercise: string, order: number): SessionBlock => ({
  id, session_id: session, row_key: row, exercise_id: exercise, alternatives: [], order_index: order,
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

describe('deplacement d\'une semaine', () => {
  // Charges de la premiere ligne apres le deplacement, dans le nouvel ordre.
  function move(grid: (Input | null)[][], from: number, to: number, opts: Parameters<typeof setup>[1] = {}) {
    const { sheet } = setup(grid, opts)
    const evaluate = (s: typeof sheet) => createEvaluator(s, (id) => opts.actual?.[id] ?? null, () => opts.pr ?? null)
    const patches = moveWeekPatches(sheet, from - 1, to - 1, evaluate)
    const weeks = [...sheet.weeks]
    weeks.splice(to - 1, 0, ...weeks.splice(from - 1, 1))
    const next = buildSheet({
      ...sheet.phase,
      weeks: weeks.map((w) => ({ ...w, sessions: w.sessions.map((s) => ({ ...s, session_blocks: s.session_blocks.map((b) => ({ ...b, ...patches.get(b.id) })) })) })),
    })
    const ev = evaluate(next)
    return {
      patches, ev,
      kg: (r = 0) => weeks.map((_, w) => ev.cell(`row-${r}`, w, 'kg').value),
      source: (w: number, r = 0) => cellSource(next, next.rows[r].cells[w - 1]!, 'kg'),
    }
  }
  const linear = [[{ kg: '80' }, { kg: '+2,5' }, { kg: '+2,5' }, { kg: '=prec*80%' }]]

  it('avance une decharge sans casser la progression', () => {
    const { kg, patches } = move(linear, 4, 3, { deload: [4] })
    expect(kg()).toEqual([80, 82.5, 66, 85])
    expect(patches.size).toBe(0)
  })
  it('fige seulement la cellule qui n\'a plus de semaine precedente', () => {
    const { kg, source, patches } = move(linear, 3, 1)
    expect(kg()).toEqual([85, 80, 82.5, 66])
    expect(source(1)).toBe('85')
    expect(patches.size).toBe(1)
  })
  it('deplace la premiere semaine vers la droite', () => {
    expect(move(linear, 1, 2).kg()).toEqual([82.5, 80, 82.5, 66])
  })
  it('les semaines citees par leur numero suivent', () => {
    const { source, kg } = move([[{ kg: '100' }, { kg: '110' }, { kg: '=S1+S2-S-1' }, { kg: '=S3+1' }]], 1, 2)
    expect(source(3)).toBe('=S2+S1-S-1')
    expect(source(4)).toBe('=S3+1')
    expect(kg()).toEqual([110, 100, 110, 111])
  })
  it('garde des charges differentes par serie', () => {
    const { ev, source } = move([[{ kg: '100/90/90' }, { kg: '+2,5' }]], 2, 1)
    expect(source(1)).toBe('102,5/92,5/92,5')
    expect(ev.plannedSets('row-0', 0).map((s) => s.kg)).toEqual([102.5, 92.5, 92.5])
  })
  it('une ligne qui depend de la cellule figee garde sa formule', () => {
    const { source, kg } = move([[{ kg: '=L2*50%' }, { kg: '=L2*50%' }], [{ kg: '100' }, { kg: '+10' }]], 2, 1)
    expect(source(1)).toBe('=L2*50%')
    expect(kg()).toEqual([55, 50])
  })
  it('les perfs suivent leur semaine', () => {
    const actual = { 'b0-1': { kg: 90, reps: 8, sets: 3 } }
    expect(move([[{ kg: '80' }, { kg: '85' }, { kg: '=réel+2,5' }]], 2, 1, { actual }).kg()).toEqual([85, 80, 82.5])
    expect(move([[{ kg: '80' }, { kg: '85' }, { kg: '=réel+2,5' }]], 1, 3, { actual }).kg()).toEqual([85, 92.5, 80])
  })
  it('laisse les erreurs deja presentes et les cellules vides', () => {
    const { source, kg } = move([[null, { kg: '+2,5' }, { kg: '80' }]], 2, 1)
    expect(source(1)).toBe('+2,5'.replace('+', '=prec+'))
    expect(kg()).toEqual([null, null, 80])
  })
  it('ne passe jamais par deux semaines de meme numero', () => {
    for (const numbers of [[1, 2, 3, 4, 5], [1, 3, 4, 8, 9]]) {
      for (let from = 0; from < 5; from++) for (let to = 0; to < 5; to++) {
        if (from === to) continue
        const weeks = numbers.map((n, i) => ({ id: `w${i}`, week_number: n }))
        const now = new Map(weeks.map((w) => [w.id, w.week_number]))
        for (const [id, n] of weekNumbers(weeks, from, to)) {
          now.set(id, n)
          expect(new Set(now.values()).size).toBe(5)
        }
        const expected = weeks.map((w) => w.id)
        expected.splice(to, 0, ...expected.splice(from, 1))
        expect([...now].sort((a, b) => a[1] - b[1]).map(([id]) => id)).toEqual(expected)
        expect([...now.values()].sort((a, b) => a - b)).toEqual(numbers)
      }
    }
  })
})

describe('duplication d\'une seance vers la semaine suivante', () => {
  // Charges de chaque ligne une fois la copie ecrite dans la semaine suivante.
  function duplicate(grid: (Input | null)[][], week: number, exact: boolean, pr?: number) {
    const { sheet, ev } = setup(grid, { pr })
    const list = nextWeekBlocks(sheet.slots[0], week - 1, ev, exact)
    for (const { target, copy } of list) if (target) Object.assign(target, copy)
    const after = createEvaluator(sheet, () => null, () => pr ?? null)
    return { list, sheet, kg: (r = 0) => sheet.weeks.map((_, w) => after.cell(`row-${r}`, w, 'kg').value), sets: (r = 0, w = week) => after.plannedSets(`row-${r}`, w) }
  }
  it('a l\'identique, la suite repart de la', () => {
    const { kg, sheet } = duplicate([[{ kg: '80' }, { kg: '+2,5' }, { kg: '+5' }, { kg: '+2,5' }]], 2, true)
    expect(kg()).toEqual([80, 82.5, 82.5, 85])
    expect(cellSource(sheet, sheet.rows[0].cells[2]!, 'kg')).toBe('82,5')
  })
  it('avec la progression, recopie la formule', () => {
    expect(duplicate([[{ kg: '80' }, { kg: '+2,5' }, { kg: '70' }]], 2, false).kg()).toEqual([80, 82.5, 85])
  })
  it('garde les charges et les reps par serie', () => {
    const { sets } = duplicate([[{ kg: '100/90/90', reps: '8/8/6' }, { kg: '+2,5', reps: '+1' }, { kg: '50', sets: '5' }]], 2, true)
    expect(sets().map((s) => [s.reps, s.kg])).toEqual([[9, 102.5], [9, 92.5], [7, 92.5]])
  })
  it('garde un pourcentage du record', () => {
    const { sheet, kg } = duplicate([[{ kg: '75%' }, { kg: '10' }]], 1, true, 100)
    expect(kg()).toEqual([75, 75])
    expect(cellSource(sheet, sheet.rows[0].cells[1]!, 'kg')).toBe('=75%*PR')
  })
  it('signale les lignes a creer, saute celles qui ne sont pas dans la seance', () => {
    const { list } = duplicate([[{ kg: '80' }, { kg: '90' }], [null, { kg: '40' }], [{ kg: '50' }, null]], 1, true)
    expect(list.map((l) => [l.rowKey, l.target?.id])).toEqual([['row-0', 'b0-1'], ['row-2', undefined]])
    expect(duplicate([[{ kg: '80' }]], 1, true).list[0].target).toBeNull()
  })
  it('ne recopie jamais l\'identite de la cellule', () => {
    const { list } = duplicate([[{ kg: '80' }, { kg: '90' }]], 1, true)
    for (const key of ['id', 'session_id', 'row_key', 'created_at']) expect(list[0].copy).not.toHaveProperty(key)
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

const sets = (kgs: number[], reps: number[]): Actual => ({
  kg: Math.max(...kgs), reps: Math.min(...reps), sets: kgs.length, bySet: kgs.map((kg, i) => ({ kg, reps: reps[i] })),
})

describe('relations libres entre seances', () => {
  it('prec2 saute les decharges, S-2 non', () => {
    const { kg } = setup([[{ kg: '80' }, { kg: '90' }, { kg: '50' }, { kg: '=prec2+1' }, { kg: '=S-2+1' }]], { deload: [3] })
    expect(kg(0, 4).value).toBe(81)
    expect(kg(0, 5).value).toBe(51)
  })
  it('signale une semaine trop lointaine', () => {
    const { kg } = setup([[{ kg: '80' }, { kg: '=prec2' }], [{ kg: '80' }, { kg: '=S-3' }]])
    expect(kg(0, 2).error).toContain('2 semaines')
    expect(kg(1, 2).error).toContain('S-3')
  })
  it('vise une autre ligne une autre semaine, et la garde apres un aller-retour', () => {
    const { sheet, kg } = setup([[{ kg: '100' }, { kg: '110' }, { kg: '120' }], [{}, {}, { kg: '=prec2L1.kg*50%' }]])
    expect(kg(1, 3).value).toBe(50)
    expect(cellSource(sheet, sheet.rows[1].cells[2]!, 'kg')).toBe('=prec2L1.kg*50%')
    const back = parseCell(sheet, sheet.rows[1].cells[2]!, 'kg', '=S-1L1+5')
    expect(back.formulas!.kg).toBe('=S-1L{row-0}+5')
  })
  it('lit une serie precise', () => {
    const { kg } = setup([[{ kg: '100/90/80' }, { kg: '=prec.kg2+1' }, { kg: '=prec2.réel3' }]], {
      actual: { 'b0-0': sets([100, 90, 85], [8, 8, 8]) },
    })
    expect(kg(0, 2).value).toBe(91)
    expect(kg(0, 3).value).toBe(85)
  })
  it('+2,5 garde des charges differentes par serie', () => {
    const { ev } = setup([[{ kg: '100/90/90' }, { kg: '+2,5' }, { kg: '+10%' }]])
    expect(ev.plannedSets('row-0', 1).map((s) => s.kg)).toEqual([102.5, 92.5, 92.5])
    expect(ev.plannedSets('row-0', 2).map((s) => s.kg)).toEqual([112.75, 101.75, 101.75])
  })
  it('reel suit chaque serie quand les charges prevues different', () => {
    const { ev } = setup([[{ kg: '100/90/90' }, { kg: '=réel+5' }]], { actual: { 'b0-0': sets([100, 95, 90], [8, 8, 8]) } })
    expect(ev.plannedSets('row-0', 1).map((s) => s.kg)).toEqual([105, 100, 95])
  })
  it('reel reste la plus lourde quand la charge prevue est unique', () => {
    const { ev } = setup([[{ kg: '60' }, { kg: '=réel+5' }]], { actual: { 'b0-0': sets([60, 65, 65], [8, 8, 8]) } })
    expect(ev.plannedSets('row-0', 1).map((s) => s.kg)).toEqual([70, 70, 70])
  })
  it('reussi demande toutes les series, chacune a ses reps', () => {
    const run = (actual: Actual) =>
      setup([[{ kg: '80', reps: '10/8/6' }, { kg: '=SI(réussi; prec+5; prec)' }]], { actual: { 'b0-0': actual } }).kg(0, 2).value
    expect(run(sets([80, 80, 80], [10, 8, 6]))).toBe(85)
    expect(run(sets([80, 80, 80], [10, 7, 6]))).toBe(80)
    expect(run(sets([80, 80], [10, 8]))).toBe(80)
  })
  it('ET et OU', () => {
    const run = (s: string) => compile(s)({ ref: () => 0, pr: () => 0 })
    expect(run('=SI(ET(1<2;3<2);1;0)')).toBe(0)
    expect(run('=SI(OU(1<2;3<2);1;0)')).toBe(1)
  })
  it('une boucle par une serie precise reste une erreur', () => {
    const { kg } = setup([[{ kg: '=kg1+1' }]])
    expect(kg(0, 1).error).toBeTruthy()
  })
})

describe('reglage de progression', () => {
  const rule: Rule = {
    line: null, when: 'prec', read: 'plan', sign: 1, amount: 2.5, unit: 'abs',
    condition: 'always', minReps: 8, maxRpe: 8, otherwise: 'keep', downPct: 10, every: 1,
  }
  it('ecrit des formules lisibles', () => {
    expect(ruleFormula(rule, 'kg')).toBe('=prec+2,5')
    expect(ruleFormula({ ...rule, read: 'real', condition: 'success' }, 'kg')).toBe('=SI(réussi; réel+2,5; réel)')
    expect(ruleFormula({ ...rule, line: 3, when: '', sign: -1, amount: 10, unit: 'pct' }, 'kg')).toBe('=L3-10%')
    expect(ruleFormula({ ...rule, line: 3, when: 'prec2', read: 'real', condition: 'reps', otherwise: 'down' }, 'kg'))
      .toBe('=SI(prec2L3.rreps>=8; prec2L3.réel+2,5; prec2L3.réel-10%)')
  })
  const preview = (s: ReturnType<typeof setup>, patches: ReturnType<typeof rulePatches>, field: 'kg' | 'reps' = 'kg') => {
    const sheet = buildSheet(patchedPhase(s.sheet.phase, s.sheet.rows[0], patches))
    const ev = createEvaluator(sheet, () => null, () => null)
    return sheet.weeks.map((_, w) => ev.cell('row-0', w, field).value)
  }
  it('augmente une semaine sur deux', () => {
    const s = setup([[{ kg: '80' }, {}, {}, {}, {}]])
    expect(preview(s, rulePatches(s.sheet, s.sheet.rows[0], 'kg', [1, 2, 3, 4], { ...rule, every: 2 }))).toEqual([80, 80, 82.5, 82.5, 85])
  })
  it('double progression : les reps montent, puis la charge', () => {
    const s = setup([[{ kg: '80', reps: '8' }, {}, {}, {}, {}]])
    const patches = doublePatches(s.sheet, s.sheet.rows[0], [1, 2, 3, 4], { from: 8, to: 10, amount: 2.5 })
    expect(preview(s, patches, 'reps')).toEqual([8, 9, 10, 8, 9])
    expect(preview(s, patches)).toEqual([80, 80, 80, 82.5, 82.5])
  })
  it('double progression : une seance ratee ne descend pas sous la fourchette', () => {
    const s = setup([[{ kg: '80', reps: '8' }, {}]])
    const patches = doublePatches(s.sheet, s.sheet.rows[0], [1], { from: 8, to: 12, amount: 2.5 })
    const sheet = buildSheet(patchedPhase(s.sheet.phase, s.sheet.rows[0], patches))
    const ev = createEvaluator(sheet, (id) => (id === 'b0-0' ? sets([80, 80, 80], [8, 8, 6]) : null), () => null)
    expect([ev.cell('row-0', 1, 'reps').value, ev.cell('row-0', 1, 'kg').value]).toEqual([8, 80])
  })
})

describe('RPE ressenti', () => {
  const grid = [[{ kg: '80' }, { kg: '=SI(ET(réussi; rpe<=8); réel+2,5; réel)' }]]
  const after = (rpe: number | null, reps = 8) =>
    setup(grid, { actual: { 'b0-0': { ...sets([80, 80, 80], [8, 8, reps]), rpe } } }).kg(0, 2).value
  it('augmente seulement si reussi et assez facile', () => {
    expect(after(8)).toBe(82.5)
    expect(after(9)).toBe(80)
    expect(after(7, 6)).toBe(80)
  })
  it('sans RPE note la charge ne monte pas, sauf tant que la seance reste a faire', () => {
    expect(after(null)).toBe(80)
    expect(setup(grid).kg(0, 2).value).toBe(82.5)
  })
  it('la fenetre Progression ecrit cette formule', () => {
    const { sheet } = setup([[{ kg: '80' }, {}]])
    const rule: Rule = {
      line: null, when: 'prec', read: 'real', sign: 1, amount: 2.5, unit: 'abs', condition: 'rpe', minReps: 1, maxRpe: 8,
      otherwise: 'keep', downPct: 5, every: 1,
    }
    expect(ruleFormula(rule, 'kg')).toBe('=SI(ET(réussi; rpe<=8); réel+2,5; réel)')
    expect(() => rulePatches(sheet, sheet.rows[0], 'kg', [1], rule)).not.toThrow()
  })
})

describe('exercice remplace ce jour-la', () => {
  it('ne fait ni monter ni bouger la charge du programme', () => {
    const { kg } = setup([[{ kg: '80' }, { kg: '=SI(réussi; réel+2,5; réel)' }]], { actual: { 'b0-0': { kg: null, reps: null, rpe: null, sets: 0, bySet: [] } } })
    expect(kg(0, 2).value).toBe(80)
  })
})

describe('sortir d\'une stagnation', () => {
  const run = (cells: Input[], kind: Relief, exercise: Partial<Exercise> = {}, actual = sets([100, 100, 100], [8, 8, 8]), deload: number[] = []) => {
    const done: Record<string, Actual> = { 'b0-0': actual }
    const { sheet, ev } = setup([cells], { actual: done, deload })
    const row = sheet.rows[0]
    const patches = reliefPatches(sheet, ev, row, kind, (id) => done[id] ?? null, { id: 'e0', uses_bodyweight: false, ...exercise } as Exercise, 80)
    if (!patches) return null
    const next = createEvaluator(buildSheet(patchedPhase(sheet.phase, row, patches)), (id) => done[id] ?? null, () => null)
    return cells.map((_, w) => next.cell('row-0', w, 'kg').value)
  }
  it('decharge : 80 % puis reprise a la derniere charge', () => {
    expect(run([{ kg: '100' }, { kg: '+2,5' }, { kg: '+2,5' }, { kg: '+2,5' }], 'deload')).toEqual([100, 80, 100, 102.5])
  })
  it('baisse : les formules suivent, les charges en dur descendent aussi', () => {
    expect(run([{ kg: '100' }, { kg: '+2,5' }, { kg: '+2,5' }], 'lower')).toEqual([100, 90, 92.5])
    expect(run([{ kg: '100' }, { kg: '100' }, { kg: '105' }], 'lower')).toEqual([100, 90, 95])
  })
  it('baisse : une decharge en dur descend aussi', () => {
    expect(run([{ kg: '100' }, { kg: '100' }, { kg: '80' }], 'lower', {}, undefined, [3])).toEqual([100, 90, 72.5])
  })
  it('au poids du corps, le pourcentage porte sur le total', () => {
    const body = { uses_bodyweight: true }
    expect(run([{ kg: '20' }, { kg: '20' }], 'lower', body, sets([20, 20, 20], [5, 5, 5]))).toEqual([20, 10])
    expect(run([{ kg: '5' }, { kg: '5' }], 'lower', body, sets([5, 5, 5], [5, 5, 5]))).toBeNull()
  })
  it('rien a faire quand le cycle est fini', () => {
    expect(run([{ kg: '100' }], 'lower')).toBeNull()
  })
})

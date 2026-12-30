import { describe, expect, it } from 'vitest'
import { selectLookup } from '../store/select'
import { applyOp, emptyTables, insert, removeSets, type Tables } from '../store/tables'
import { buildSheet } from '../sheet/model'
import { createEvaluator } from '../sheet/evaluate'
import { optionSets, sessionsAhead } from '../sheet/optionLoad'
import { cycleReport } from '../sheet/report'
import type { PhaseWithWeeks } from '../types/program'
import { toCsv } from './export'
import { outingsOf } from './history'
import { exerciseIn, optionsOf, toggleGym } from './options'
import { plateauOf } from './plateau'
import { warmupSets } from './warmup'
import { guessDate, parsePerf, perfText } from '../sheet/perf'

// Une ligne "bench" sur plusieurs semaines. done[w] = series faites, null = pas fait.
type Done = { reps: number; kg: number | null; exercise_id?: string; comment?: string }[] | null
function world(done: Done[], opts: { plan?: number; bodyweight?: boolean; deload?: number[]; weights?: [string, number][] } = {}) {
  const day = (w: number) => new Date(Date.UTC(2026, 9, 5 + w * 7)).toISOString().slice(0, 10) // des lundis
  const t = emptyTables() as unknown as Record<keyof Tables, unknown[]>
  t.exercises = [
    { id: 'bench', name: 'Développé', uses_bodyweight: opts.bodyweight ?? false, counts_in_volume: true, secondary_muscle_groups: [] },
    { id: 'autre', name: 'Machine; convergente', uses_bodyweight: false, counts_in_volume: true, secondary_muscle_groups: [] },
  ]
  t.programs = [{ id: 'prog', name: 'Force', created_at: '' }]
  t.phases = [{ id: 'ph', program_id: 'prog', name: 'Bloc 1', order_index: 0 }]
  t.body_weights = (opts.weights ?? []).map(([measured_on, weight_kg], i) => ({ id: `bw${i}`, measured_on, weight_kg }))
  done.forEach((sets, w) => {
    t.weeks.push({ id: `w${w}`, phase_id: 'ph', week_number: w + 1, is_deload: opts.deload?.includes(w + 1) ?? false })
    t.sessions.push({ id: `s${w}`, week_id: `w${w}`, slot_key: 'push', name: 'Push', order_index: 0 })
    t.session_blocks.push({ id: `b${w}`, session_id: `s${w}`, row_key: 'r', exercise_id: 'bench', order_index: 0, sets: 2, reps: 8, weight: opts.plan ?? 80, weight_mode: 'fixed', formulas: {}, no_sets_mode: false })
    if (!sets) return
    t.workout_logs.push({ id: `l${w}`, session_id: `s${w}`, performed_on: day(w), gym_id: null })
    sets.forEach((s, i) => t.set_logs.push({
      id: `x${w}${i}`, workout_log_id: `l${w}`, session_block_id: `b${w}`, set_index: i, completed: true, actual_reps: s.reps, actual_weight: s.kg,
      planned_reps: 8, planned_weight: s.exercise_id ? null : (opts.plan ?? 80), planned_ref_weight: s.exercise_id ? null : (opts.plan ?? 80),
      actual_rpe: null, exercise_id: s.exercise_id ?? null, comment: s.comment ?? null, created_at: `${w}${i}`,
    }))
  })
  const tables = t as unknown as Tables
  const lookup = selectLookup(tables)
  const phase = {
    ...tables.phases[0],
    weeks: tables.weeks.map((w) => ({ ...w, sessions: tables.sessions.filter((s) => s.week_id === w.id).map((s) => ({ ...s, session_blocks: tables.session_blocks.filter((b) => b.session_id === s.id) })) })),
  } as PhaseWithWeeks
  const sheet = buildSheet(phase)
  const evaluator = createEvaluator(sheet, (id) => lookup.actuals.get(id) ?? null, () => null)
  return { tables, lookup, sheet, evaluator, today: day(done.length - 1), day }
}
const two = (reps: number, kg: number | null): Done => [{ reps, kg }, { reps, kg }]

describe('suppression de perfs', () => {
  const drop = (tables: Tables, ids: string[]) => removeSets(tables, ids).reduce(applyOp, tables)
  it('retire une serie et garde le reste de la seance', () => {
    const after = drop(world([two(8, 80), two(8, 85)]).tables, ['x10'])
    expect(after.set_logs.map((s) => s.id)).toEqual(['x00', 'x01', 'x11'])
    expect(after.workout_logs).toHaveLength(2)
    expect(outingsOf('bench', selectLookup(after)).map((o) => o.sets.length)).toEqual([2, 1])
  })
  it('retire un exercice sans toucher aux autres de la seance', () => {
    const { tables } = world([[{ reps: 8, kg: 80 }, { reps: 8, kg: 45, exercise_id: 'autre' }]])
    const lookup = selectLookup(drop(tables, ['x00']))
    expect(outingsOf('bench', lookup)).toHaveLength(0)
    expect(outingsOf('autre', lookup)).toHaveLength(1)
  })
  it('une seance videe disparait, pas les autres', () => {
    const after = drop(world([two(8, 80), two(8, 85)]).tables, ['x10', 'x11'])
    expect(after.workout_logs.map((l) => l.id)).toEqual(['l0'])
    expect(after.set_logs).toHaveLength(2)
  })
})

describe('stagnation', () => {
  const stuck = (done: Done[], deload: number[] = [], late = false) => {
    const { lookup, today } = world(done, { deload })
    const ids = new Set(deload.map((n) => `s${n - 1}`))
    return plateauOf(outingsOf('bench', lookup), (s) => ids.has(s), late ? '2027-03-01' : today) != null
  }
  it('trois semaines sans mieux', () => {
    expect(stuck([two(8, 80), two(8, 80), two(8, 80), two(7, 80)])).toBe(true)
  })
  it('une rep de plus est un progres', () => {
    expect(stuck([two(8, 80), two(8, 80), two(8, 80), two(9, 80)])).toBe(false)
  })
  it('pas assez de recul, decharge ignoree, ou exercice abandonne', () => {
    expect(stuck([two(8, 80), two(8, 80), two(8, 80)])).toBe(false)
    expect(stuck([two(8, 80), two(8, 80), two(8, 60), two(8, 80)], [3])).toBe(false)
    expect(stuck([two(8, 80), two(8, 80), two(8, 80), two(8, 80)], [], true)).toBe(false)
  })
  it('un cycle reparti plus bas qui remonte n\'est pas une stagnation', () => {
    expect(stuck([two(8, 100), two(8, 80), two(8, 85), two(8, 90)])).toBe(false)
  })
})

describe('exercice remplace', () => {
  const done: Done[] = [two(8, 80), [{ reps: 10, kg: 50, exercise_id: 'autre' }, { reps: 10, kg: 50, exercise_id: 'autre' }]]
  it('compte pour celui qui a ete fait, pas pour celui du programme', () => {
    const { lookup } = world(done)
    expect(outingsOf('bench', lookup)).toHaveLength(1)
    expect(outingsOf('autre', lookup).map((o) => o.raw.top)).toEqual([50])
    expect(lookup.actuals.get('b1')).toMatchObject({ kg: null, sets: 0 })
  })
})

describe('poids du corps', () => {
  it('s\'ajoute au lest, a la pesee connue ce jour-la', () => {
    const { lookup, day } = world([two(5, null), two(5, 10)], { bodyweight: true, weights: [['2026-10-01', 80], ['2026-10-12', 82]] })
    expect(outingsOf('bench', lookup).map((o) => o.ref.top)).toEqual([80, 92])
    expect(lookup.bodyWeightAt(day(0))).toBe(80)
    expect(lookup.bodyWeightAt('2020-01-01')).toBe(80)
  })
})

describe('bilan de cycle', () => {
  it('compare le debut et la fin, sans la decharge', () => {
    const { sheet, evaluator, lookup } = world([two(8, 80), [{ reps: 8, kg: 88 }, { reps: 6, kg: 80 }], two(8, 60), null], { deload: [3] })
    const r = cycleReport(sheet, evaluator, lookup)
    expect(r.sessions).toEqual({ done: 3, total: 4 })
    expect(r.sets).toEqual({ done: 6, total: 8 })
    expect(r.met).toEqual({ done: 1, total: 3 })
    expect(r.rows[0].gain).toBeCloseTo(0.1)
    expect(r.rows[0].end).toMatchObject({ kg: 88, week: 1 })
    expect(r.rows[0].planned).toMatchObject({ kg: 80, reps: 8 })
    expect(r.volume).toBe(80 * 16 + 88 * 8 + 80 * 6 + 60 * 16)
  })
})

describe('echauffement', () => {
  it('monte vers la charge de travail, au pas de la salle', () => {
    expect(warmupSets(null, 100, 2.5)).toEqual([{ reps: 8, kg: 40 }, { reps: 5, kg: 60 }, { reps: 3, kg: 80 }])
    expect(warmupSets(null, 10, 5)).toEqual([{ reps: 8, kg: 5 }])
    expect(warmupSets(null, null, 5)).toEqual([])
  })
})

describe('export', () => {
  it('une ligne par serie, lisible par un Excel francais et sans formule injectee', () => {
    const { tables, lookup } = world([[{ reps: 8, kg: 82.5, comment: '=1+1' }, { reps: 8, kg: 40, exercise_id: 'autre', comment: 'a; "b"' }]])
    const lines = toCsv(tables, lookup).split('\r\n')
    expect(lines).toHaveLength(3)
    expect(lines[1]).toBe("2026-10-05;Force;Bloc 1;1;Push;;Développé;;1;8;80;8;82,5;;82,5;;'=1+1")
    expect(lines[2]).toContain('"Machine; convergente";Développé;2;8;;8;40;')
    expect(lines[2]).toContain('"a; ""b"""')
  })
})

it('une pesee ajoutee est visible tout de suite', () => {
  const row = { id: 'a', user_id: 'u', measured_on: '2026-12-01', weight_kg: 79, created_at: '' }
  expect(selectLookup(applyOp(emptyTables(), insert('body_weights', [row]))).bodyWeightAt('2026-12-02')).toBe(79)
})

describe('saisie apres coup', () => {
  const kgs = (reps: string, kg: string, planned = 3) => parsePerf(reps, kg, planned)?.map((s) => `${s.reps}x${s.kg}`)
  it('lit les ecritures courantes', () => {
    expect(kgs('8/8/6', '82,5')).toEqual(['8x82.5', '8x82.5', '6x82.5'])
    expect(kgs('3x8', '80/75/75 kg')).toEqual(['8x80', '8x75', '8x75'])
    expect(kgs('8', '80', 4)).toHaveLength(4)
    expect(kgs('1x5', '')).toEqual(['5xnull'])
    expect(kgs('', '')).toBeUndefined()
  })
  it.each([['', '80'], ['8/8', '80/75/75'], ['huit', '80'], ['8', 'lourd'], ['40x8', '80']])('refuse %s a %s', (reps, kg) => {
    expect(() => parsePerf(reps, kg, 3)).toThrow()
  })
  it('se relit a l\'identique', () => {
    for (const sets of [[{ reps: 5, kg: 100 }], [{ reps: 8, kg: 80 }, { reps: 6, kg: 75 }], [{ reps: 8, kg: null }, { reps: 8, kg: null }]]) {
      const t = perfText(sets)
      expect(parsePerf(t.reps, t.kg, 3)).toEqual(sets)
    }
  })
  it('devine la date d\'apres la semaine voisine, jamais dans le futur', () => {
    expect(guessDate(['2026-12-01', null, null], 1, '2026-12-29')).toBe('2026-12-08')
    expect(guessDate([null, null, '2026-12-22'], 0, '2026-12-29')).toBe('2026-12-08')
    expect(guessDate(['2026-12-28', null], 1, '2026-12-29')).toBe('2026-12-29')
  })
})

describe('options d\'exercice', () => {
  const block = { exercise_id: 'bench', alternatives: [{ exercise_id: 'machine', gym_ids: ['g2'], step_kg: 2.5 }, { exercise_id: 'halteres', gym_ids: [], step_kg: null }] }
  it('suit la salle, sinon garde le principal', () => {
    expect([exerciseIn(block, 'g2'), exerciseIn(block, 'g1'), exerciseIn(block, null)]).toEqual(['machine', 'bench', 'bench'])
    expect(exerciseIn({ exercise_id: 'bench' }, 'g2')).toBe('bench')
  })
  it('ignore une option devenue l\'exercice principal', () => {
    expect(optionsOf({ ...block, exercise_id: 'machine' }).map((a) => a.exercise_id)).toEqual(['halteres'])
  })
  it('une salle n\'a qu\'une option d\'office', () => {
    const moved = toggleGym(block.alternatives, 'halteres', 'g2')
    expect(moved.map((a) => a.gym_ids)).toEqual([[], ['g2']])
    expect(toggleGym(moved, 'halteres', 'g2').map((a) => a.gym_ids)).toEqual([[], []])
  })
})

describe('progression d\'une option', () => {
  const machine = (reps: number, kg: number, n = 2): Done => Array.from({ length: n }, () => ({ reps, kg, exercise_id: 'autre' }))
  // Charges prevues en derniere semaine, ou `week`.
  const target = (done: Done[], opts: { deload?: number[]; step?: number | null; week?: number } = {}) => {
    const { sheet, evaluator, lookup } = world(done, opts)
    const row = sheet.rows[0]
    for (const c of row.cells) c!.alternatives = [{ exercise_id: 'autre', gym_ids: [], step_kg: opts.step === undefined ? 2.5 : opts.step }]
    const week = opts.week ?? done.length - 1
    const ahead = sessionsAhead(sheet, row, week, (id) => lookup.doneByBlock.has(id))
    if (ahead == null) return null
    return optionSets({ sheet, evaluator, lookup, row, week, exerciseId: 'autre', date: '9999-12-31', ahead }).map((s) => s.kg)
  }
  it('monte apres une seance reussie, sinon garde la charge', () => {
    expect(target([machine(8, 45), null])).toEqual([47.5, 47.5])
    expect(target([machine(7, 45), null])).toEqual([45, 45])
    expect(target([machine(8, 45, 1), null])).toEqual([45, 45]) // une serie manque
  })
  it('n\'est pas remise a zero par une semaine sur l\'exercice principal', () => {
    expect(target([machine(8, 45), two(8, 80), null])).toEqual([47.5, 47.5])
  })
  it('projette les semaines suivantes', () => {
    expect(target([machine(8, 45), null, null, null])).toEqual([52.5, 52.5])
    expect(target([machine(7, 45), null, null])).toEqual([47.5, 47.5])
    expect(target([machine(8, 45), null], { week: 0 })).toBeNull()
  })
  it('descend en decharge puis repart de la derniere semaine normale', () => {
    expect(target([machine(8, 50), null], { deload: [2] })).toEqual([40, 40])
    expect(target([machine(8, 50), machine(8, 40), null], { deload: [2] })).toEqual([52.5, 52.5])
    expect(target([machine(8, 50), null, null], { deload: [2] })).toEqual([52.5, 52.5])
  })
  it('jamais faite ou sans progression : pas de charge prevue', () => {
    expect(target([two(8, 80), null])).toEqual([null, null])
    expect(target([machine(8, 45), null], { step: null })).toEqual([null, null])
    expect(target([machine(8, 45), null], { step: 0 })).toEqual([45, 45])
  })
})

import { useState } from 'react'
import { Button, Label, Modal, Segmented, Select } from '../components/ui'
import { fmt, parseNum } from '../lib/format'
import { patchBlocks } from '../store/actions'
import type { Lookup } from '../store/hooks'
import type { PlanField } from '../types/program'
import { createEvaluator, type Evaluator } from './evaluate'
import { FormulaError } from './formula'
import { buildSheet, type Sheet, type SheetRow } from './model'
import { doublePatches, patchedPhase, ruleFormula, rulePatches, type Patches, type Rule } from './progression'
import { joinReps } from './summary'

const TITLES: Record<PlanField, string> = { sets: 'séries', reps: 'reps', kg: 'charge' }

export function ProgressionForm({ sheet, row, week, field, lookup, onClose }: {
  sheet: Sheet
  row: SheetRow
  week: number
  field: PlanField
  lookup: Lookup
  onClose: () => void
}) {
  const [mode, setMode] = useState<'rule' | 'double'>('rule')
  const [line, setLine] = useState('')
  const [when, setWhen] = useState('prec')
  const [read, setRead] = useState<Rule['read']>('plan')
  const [sign, setSign] = useState('+')
  const [amount, setAmount] = useState(field === 'kg' ? '2,5' : '1')
  const [unit, setUnit] = useState<Rule['unit']>('abs')
  const [condition, setCondition] = useState<Rule['condition']>('always')
  const [minReps, setMinReps] = useState('8')
  const [maxRpe, setMaxRpe] = useState('8')
  const [otherwise, setOtherwise] = useState<Rule['otherwise']>('keep')
  const [downPct, setDownPct] = useState('10')
  const [every, setEvery] = useState('1')
  const [low, setLow] = useState(String(row.cells[week]?.reps ?? 8))
  const [high, setHigh] = useState(String((row.cells[week]?.reps ?? 8) + 4))

  const usable = sheet.weeks.map((_, w) => w).filter((w) => row.cells[w])
  const normal = (from: number) => usable.filter((w) => w >= from && !sheet.weeks[w].is_deload)
  const [picked, setPicked] = useState<number[] | null>(null)
  // Une relation avec la meme semaine vaut aussi pour la cellule de depart.
  const suggested = normal(when === '' ? week : week + 1)
  const weeks = picked ?? (suggested.length ? suggested : [week])

  const nameOf = (r: SheetRow) => lookup.exercises.get(r.exerciseId)?.name ?? 'Exercice'
  const slotName = (r: SheetRow) => sheet.slots.find((s) => s.key === r.slotKey)?.name.trim() ?? ''
  const others = sheet.rows
    .filter((r) => r.key !== row.key && r.cells.some((c) => c && !c.no_sets_mode))
    .sort((a, b) => Number(b.exerciseId === row.exerciseId) - Number(a.exerciseId === row.exerciseId))
  const twin = others.some((r) => r.exerciseId === row.exerciseId)

  const pickLine = (value: string) => {
    setLine(value)
    if (value && when === 'prec') setWhen('')
    if (!value && when === '') setWhen('prec')
    if (value && when === 'dern') setWhen('')
  }

  const whenOptions = [
    ...(line ? [{ value: '', label: 'La même semaine' }] : []),
    { value: 'prec', label: 'La semaine précédente' },
    ...[2, 3, 4].filter((n) => n < sheet.weeks.length).map((n) => ({ value: `prec${n}`, label: `Il y a ${n} semaines` })),
    ...(!line && twin ? [{ value: 'dern', label: "La dernière fois que l'exo apparaît" }] : []),
    ...sheet.weeks.map((_, w) => ({ value: `S${w + 1}`, label: `Toujours la semaine ${w + 1}` })),
  ]

  const compute = (): { patches: Patches; evaluator: Evaluator; formula: string } | { error: string } => {
    const num = (raw: string, what: string, whole = false) => {
      const n = parseNum(raw)
      if (n == null || n < 0 || (whole && (!Number.isInteger(n) || n < 1))) throw new FormulaError(`${what} : il faut un nombre${whole ? ' entier' : ''}.`)
      return n
    }
    try {
      let patches: Patches
      let formula = ''
      if (mode === 'double') {
        patches = doublePatches(sheet, row, weeks, {
          from: num(low, 'Bas de la fourchette', true), to: num(high, 'Haut de la fourchette', true), amount: num(amount, 'Augmentation'),
        })
      } else {
        const rule: Rule = {
          line: line ? Number(line) : null, when, read: field === 'sets' ? 'plan' : read,
          sign: sign === '+' ? 1 : -1, amount: num(amount, 'Changement'), unit, condition,
          minReps: condition === 'reps' ? num(minReps, 'Reps minimum', true) : 1,
          maxRpe: condition === 'rpe' ? num(maxRpe, 'RPE maximum') : 10,
          otherwise, downPct: otherwise === 'down' ? num(downPct, 'Baisse') : 0, every: Number(every),
        }
        patches = rulePatches(sheet, row, field, weeks, rule)
        formula = ruleFormula(rule, field)
      }
      const next = buildSheet(patchedPhase(sheet.phase, row, patches))
      return {
        patches, formula,
        evaluator: createEvaluator(next, (id) => lookup.actuals.get(id) ?? null, (id) => lookup.exercises.get(id)?.pr_weight ?? null),
      }
    } catch (e) {
      return { error: (e as Error).message }
    }
  }
  const result = compute()

  const shown = (w: number): { text: string; error?: string } => {
    if ('error' in result) return { text: '' }
    const fields: PlanField[] = mode === 'double' ? ['reps', 'kg'] : [field]
    const planned = result.evaluator.plannedSets(row.key, w)
    const parts: string[] = []
    for (const f of fields) {
      const cell = result.evaluator.cell(row.key, w, f)
      if (cell.error) return { text: '!', error: cell.error }
      const kgs = planned.map((s) => s.kg)
      if (f === 'kg') parts.push((kgs.some((k) => k !== kgs[0]) ? kgs.map(fmt).join('/') : fmt(cell.value)) || '?')
      else if (f === 'reps') parts.push(planned.some((s) => s.reps !== planned[0].reps) ? joinReps(planned) : fmt(cell.value))
      else parts.push(fmt(cell.value))
    }
    return { text: parts.join(' × ') }
  }
  const error = 'error' in result ? result.error : weeks.map((w) => shown(w).error && `S${w + 1} : ${shown(w).error}`).find(Boolean)

  const toggle = (w: number) => setPicked(weeks.includes(w) ? weeks.filter((x) => x !== w) : [...weeks, w].sort((a, b) => a - b))
  const small = 'field w-20! shrink-0 text-center'

  return (
    <Modal
      title={mode === 'double' ? 'Progression : reps et charge' : `Progression : ${TITLES[field]}`}
      onClose={onClose}
      footer={
        <Button
          variant="primary"
          disabled={!!error || !weeks.length}
          onClick={() => {
            if ('error' in result) return
            patchBlocks([...result.patches].map(([w, patch]) => [row.cells[w]!.id, patch]))
            onClose()
          }}
        >
          Appliquer à {weeks.length} semaine{weeks.length > 1 ? 's' : ''}
        </Button>
      }
    >
      <div className="flex flex-col gap-5">
        <p className="text-dim">{nameOf(row)}, {slotName(row)}</p>
        {field !== 'sets' && (
          <Segmented
            label="Type de progression" value={mode} onChange={setMode}
            options={[{ value: 'rule', label: 'Sur mesure' }, { value: 'double', label: 'Reps, puis charge' }]}
          />
        )}

        {mode === 'double' ? (
          <div className="flex flex-col gap-3">
            <p className="text-sm leading-relaxed text-dim">Une rep de plus par séance à la même charge. Quand toutes tes séries atteignent le haut, la charge monte et tu repars du bas.</p>
            <div className="grid grid-cols-3 gap-3">
              <Label label="De (reps)"><input className="field" inputMode="numeric" value={low} onChange={(e) => setLow(e.target.value)} /></Label>
              <Label label="À (reps)"><input className="field" inputMode="numeric" value={high} onChange={(e) => setHigh(e.target.value)} /></Label>
              <Label label="Puis + kg"><input className="field" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></Label>
            </div>
          </div>
        ) : (
          <>
            <fieldset className="flex flex-col gap-3">
              <legend className="mb-2 font-semibold">Partir de</legend>
              <div className="grid gap-3 sm:grid-cols-2">
                <Select
                  aria-label="Exercice de départ" value={line} onChange={(e) => pickLine(e.target.value)}
                  options={[{ value: '', label: 'Ce même exercice' }, ...others.map((r) => ({ value: String(r.line), label: `L${r.line} ${nameOf(r)} (${slotName(r)})` }))]}
                />
                <Select aria-label="Semaine de départ" value={when} onChange={(e) => setWhen(e.target.value)} options={whenOptions} />
              </div>
              {field !== 'sets' && (
                <Segmented
                  label="Valeur de départ" value={read} onChange={setRead}
                  options={[{ value: 'plan', label: 'Ce qui était prévu' }, { value: 'real', label: "Ce que j'ai fait" }]}
                />
              )}
            </fieldset>

            <fieldset>
              <legend className="mb-2 font-semibold">Changement</legend>
              <div className="flex gap-2">
                <Select aria-label="Sens" className="w-32! shrink-0" value={sign} onChange={(e) => setSign(e.target.value)} options={[{ value: '+', label: 'Ajouter' }, { value: '-', label: 'Retirer' }]} />
                <input aria-label="Changement" className={small} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
                <Select
                  aria-label="Unité" className="min-w-0" value={unit} onChange={(e) => setUnit(e.target.value as Rule['unit'])}
                  options={[{ value: 'abs', label: field === 'sets' ? 'séries' : field }, { value: 'pct', label: '%' }]}
                />
              </div>
            </fieldset>

            <fieldset className="flex flex-col gap-2">
              <legend className="mb-2 font-semibold">Quand</legend>
              <div className="flex gap-2">
                <Select
                  aria-label="Condition" value={condition} onChange={(e) => setCondition(e.target.value as Rule['condition'])}
                  options={[
                    { value: 'always', label: 'Dans tous les cas' },
                    { value: 'success', label: 'Si toutes les séries sont réussies' },
                    { value: 'reps', label: 'Si chaque série atteint ce nombre de reps' },
                    { value: 'rpe', label: 'Si tout est réussi sans dépasser ce RPE' },
                  ]}
                />
                {condition === 'reps' && <input aria-label="Reps minimum" className={small} inputMode="numeric" value={minReps} onChange={(e) => setMinReps(e.target.value)} />}
                {condition === 'rpe' && <input aria-label="RPE maximum" className={small} inputMode="decimal" value={maxRpe} onChange={(e) => setMaxRpe(e.target.value)} />}
              </div>
              {condition === 'rpe' && <p className="text-sm text-dim">Sans RPE noté pendant la séance, la charge n'augmente pas.</p>}
              {condition !== 'always' && (
                <div className="flex gap-2">
                  <Select
                    aria-label="Sinon" value={otherwise} onChange={(e) => setOtherwise(e.target.value as Rule['otherwise'])}
                    options={[{ value: 'keep', label: 'Sinon, ne rien changer' }, { value: 'down', label: 'Sinon, baisser de (%)' }]}
                  />
                  {otherwise === 'down' && <input aria-label="Baisse en %" className={small} inputMode="decimal" value={downPct} onChange={(e) => setDownPct(e.target.value)} />}
                </div>
              )}
              {when === 'prec' && (
                <Select
                  aria-label="Rythme" value={every} onChange={(e) => setEvery(e.target.value)}
                  options={[{ value: '1', label: 'Chaque semaine choisie' }, ...['2', '3', '4'].map((n) => ({ value: n, label: `Une semaine sur ${n}, stable entre-temps` }))]}
                />
              )}
            </fieldset>
          </>
        )}

        <fieldset>
          <legend className="mb-2 font-semibold">Semaines concernées</legend>
          <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-4">
            {usable.map((w) => {
              const on = weeks.includes(w)
              const { text } = shown(w)
              return (
                <button
                  key={w} type="button" aria-pressed={on} onClick={() => toggle(w)}
                  className={`flex min-h-14 flex-col items-center justify-center rounded-md border px-1 ${on ? 'border-link bg-raised' : 'border-line text-dim'}`}
                >
                  <span className="text-xs text-dim">S{w + 1}{sheet.weeks[w].is_deload && ' décharge'}</span>
                  <span className={`font-semibold ${text.length > 9 ? 'narrow text-xs' : ''} ${text === '!' ? 'text-bad' : ''}`}>{text}</span>
                </button>
              )
            })}
          </div>
          <p className="mt-2 text-sm leading-relaxed text-dim">Touche une semaine pour l'ajouter ou la retirer. Les séances pas encore faites supposent l'objectif atteint.</p>
        </fieldset>
        {error ? <p role="alert" className="text-bad">{error}</p> : 'formula' in result && result.formula && (
          <p className="text-sm text-dim">Formule écrite : <span className="text-ink">{result.formula}</span></p>
        )}
      </div>
    </Modal>
  )
}

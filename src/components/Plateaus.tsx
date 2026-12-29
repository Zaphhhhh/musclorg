import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { fmt, fmtDate, todayISO } from '../lib/format'
import { outingsOf } from '../lib/history'
import { plateauOf, type Plateau } from '../lib/plateau'
import { createEvaluator, type Evaluator } from '../sheet/evaluate'
import { buildSheet, type Sheet } from '../sheet/model'
import { patchedPhase } from '../sheet/progression'
import { reliefPatches, type Relief } from '../sheet/relief'
import { summarize } from '../sheet/summary'
import { useSheet } from '../sheet/useSheet'
import { patchBlocks } from '../store/actions'
import { useTables, type Lookup } from '../store/hooks'
import type { Exercise } from '../types/exercise'
import type { PhaseWithWeeks } from '../types/program'
import { Button, Modal, Segmented } from './ui'

const KEY = 'musclorg:stagnation'
const QUIET = 28 * 864e5

// Exercices dont on a deja traite ou ignore l'alerte, avec la date.
function readHidden(): Record<string, number> {
  try {
    return (JSON.parse(localStorage.getItem(KEY) ?? 'null') as Record<string, number> | null) ?? {}
  } catch {
    return {}
  }
}

export function Plateaus({ phase, programId }: { phase: PhaseWithWeeks; programId: string }) {
  const { sheet, lookup } = useSheet(phase)
  const { sessions, weeks } = useTables()
  const [hidden, setHidden] = useState(readHidden)
  const [now] = useState(() => Date.now())
  const [open, setOpen] = useState<Exercise | null>(null)

  const found = useMemo(() => {
    const deloadWeeks = new Set(weeks.filter((w) => w.is_deload).map((w) => w.id))
    const deloads = new Set(sessions.filter((s) => deloadWeeks.has(s.week_id)).map((s) => s.id))
    const ids = new Set((sheet?.rows ?? []).flatMap((r) => r.cells.flatMap((c) => (c && !c.no_sets_mode ? [c.exercise_id] : []))))
    return [...ids].flatMap((id) => {
      const exercise = lookup.exercises.get(id)
      const plateau = exercise && plateauOf(outingsOf(id, lookup), (s) => deloads.has(s), todayISO())
      return plateau ? [{ exercise, plateau }] : []
    })
  }, [sheet, lookup, sessions, weeks])

  const list = found.filter((f) => now - (hidden[f.exercise.id] ?? 0) > QUIET)
  const hide = (id: string) => {
    const next = { ...hidden, [id]: now }
    setHidden(next)
    localStorage.setItem(KEY, JSON.stringify(next))
  }
  if (!list.length) return null

  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-lg">Ça ne monte plus</h2>
      <ul className="flex flex-col divide-y divide-line rounded-lg bg-panel px-4">
        {list.map(({ exercise, plateau }) => (
          <li key={exercise.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3">
            <div className="min-w-0">
              <p>{exercise.name}</p>
              <p className="text-sm text-dim">{describe(plateau)}</p>
            </div>
            <div className="flex gap-1">
              <Button size="sm" onClick={() => setOpen(exercise)}>Que faire ?</Button>
              <Button size="sm" variant="ghost" onClick={() => hide(exercise.id)}>Ignorer</Button>
            </div>
          </li>
        ))}
      </ul>
      {open && <ReliefModal key={open.id} exercise={open} phase={phase} programId={programId} onClose={() => setOpen(null)} onDone={() => hide(open.id)} />}
    </section>
  )
}

const describe = ({ best }: Plateau) =>
  `3 semaines sans battre ${summarize(best.sets.map((s) => ({ reps: s.actual_reps, kg: s.actual_weight })))} (${fmtDate(best.date, { day: 'numeric', month: 'short' })})`

function reliefPlan(sheet: Sheet, evaluator: Evaluator, lookup: Lookup, exercise: Exercise, phase: PhaseWithWeeks, kind: Relief) {
  const actualOf = (id: string) => lookup.actuals.get(id) ?? null
  const body = lookup.bodyWeightAt(todayISO())
  const reached = (key: string) =>
    Math.max(0, ...(sheet.rows.find((r) => r.key === key)?.cells ?? []).map((c) => (c && lookup.actuals.get(c.id)?.kg) || 0))
  // Exercice present sur plusieurs lignes : on agit sur la plus lourde.
  const rows = sheet.rows.filter((r) => r.cells.some((c) => c?.exercise_id === exercise.id)).sort((a, b) => reached(b.key) - reached(a.key))
  for (const row of rows) {
    const patches = reliefPatches(sheet, evaluator, row, kind, actualOf, exercise, body)
    if (!patches) continue
    const after = createEvaluator(buildSheet(patchedPhase(phase, row, patches)), actualOf, (id) => lookup.exercises.get(id)?.pr_weight ?? null)
    const from = Math.min(...patches.keys())
    const preview = row.cells.flatMap((c, w) =>
      c && w >= from ? [{ week: w, deload: sheet.weeks[w].is_deload, before: evaluator.cell(row.key, w, 'kg').value, after: after.cell(row.key, w, 'kg').value }] : []
    )
    return { row, patches, preview }
  }
  return null
}

function ReliefModal({ exercise, phase, programId, onClose, onDone }: {
  exercise: Exercise; phase: PhaseWithWeeks; programId: string; onClose: () => void; onDone: () => void
}) {
  const { sheet, evaluator, lookup } = useSheet(phase)
  const [kind, setKind] = useState<Relief>('deload')

  const plan = sheet && evaluator && reliefPlan(sheet, evaluator, lookup, exercise, phase, kind)

  return (
    <Modal
      title={exercise.name} onClose={onClose}
      footer={plan && (
        <Button
          variant="primary"
          onClick={() => {
            patchBlocks([...plan.patches].map(([week, patch]) => [plan.row.cells[week]!.id, patch]))
            onDone()
            onClose()
          }}
        >
          Appliquer au programme
        </Button>
      )}
    >
      <div className="flex flex-col gap-4">
        <Segmented<Relief>
          label="Solution" value={kind} onChange={setKind}
          options={[{ value: 'deload', label: 'Séance de décharge' }, { value: 'lower', label: 'Baisser de 10 %' }]}
        />
        <p className="leading-relaxed text-dim">
          {kind === 'deload'
            ? 'Une séance légère à 80 % pour récupérer, puis tu reprends à ta dernière charge.'
            : 'Tu redescends de 10 % et la progression repart de là : plus long, mais utile si la technique ou les reps se dégradent.'}
        </p>
        {plan ? (
          <table className="w-full text-[15px]">
            <thead><tr className="text-left text-sm text-dim"><th className="py-1 font-normal">Semaine</th><th className="font-normal">Prévu</th><th className="font-normal">Deviendra</th></tr></thead>
            <tbody>
              {plan.preview.map((p) => (
                <tr key={p.week} className="border-t border-line">
                  <th scope="row" className="py-1.5 text-left font-normal">S{p.week + 1}{p.deload && ' (décharge)'}</th>
                  <td className="text-dim">{p.before == null ? '' : `${fmt(p.before)} kg`}</td>
                  <td className={p.after !== p.before ? 'font-semibold' : 'text-dim'}>{p.after == null ? '' : `${fmt(p.after)} kg`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="leading-relaxed">
            Il n'y a pas de charge à alléger dans la suite de ce cycle.{' '}
            <Link to={`/programs/${programId}?cycle=${phase.id}`} className="text-link underline">Ouvrir le tableur</Link>
          </p>
        )}
      </div>
    </Modal>
  )
}

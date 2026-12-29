import { useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Button, Empty, Page } from '../components/ui'
import { fmt, plural } from '../lib/format'
import { CycleForm } from '../sheet/CycleForms'
import { cycleReport, type Best, type ReportRow } from '../sheet/report'
import { useSheet } from '../sheet/useSheet'
import { usePrograms } from '../store/hooks'

export default function ReportPage() {
  const { id, phaseId } = useParams()
  const navigate = useNavigate()
  const program = usePrograms().find((p) => p.id === id)
  const phase = program?.phases.find((p) => p.id === phaseId)
  const { sheet, evaluator, lookup } = useSheet(phase)
  const [creating, setCreating] = useState(false)
  const report = useMemo(() => (sheet && evaluator ? cycleReport(sheet, evaluator, lookup) : null), [sheet, evaluator, lookup])

  if (!program || !phase || !report || !sheet) {
    return <Page title="Cycle introuvable"><Link to="/programs"><Button>Voir mes programmes</Button></Link></Page>
  }
  const toSheet = `/programs/${program.id}?cycle=${phase.id}`
  const next = <Button variant="primary" onClick={() => setCreating(true)}>Créer le cycle suivant</Button>
  const groups = [
    { title: 'En progrès', tone: 'text-good', rows: report.rows.filter((r) => r.gain != null && r.gain > 0.005).sort((a, b) => b.gain! - a.gain!) },
    { title: 'Stables', tone: 'text-dim', rows: report.rows.filter((r) => r.gain != null && Math.abs(r.gain) <= 0.005) },
    { title: 'En baisse', tone: 'text-warn', rows: report.rows.filter((r) => r.gain != null && r.gain < -0.005).sort((a, b) => a.gain! - b.gain!) },
    { title: 'Pas assez de séances pour comparer', tone: 'text-dim', rows: report.rows.filter((r) => r.gain == null) },
  ].filter((g) => g.rows.length)
  const share = (part: { done: number; total: number }) => (part.total ? `${Math.round((part.done / part.total) * 100)} %` : 'Aucun')
  const stats = [
    { label: 'Séances faites', value: `${report.sessions.done} sur ${report.sessions.total}` },
    { label: 'Séries faites', value: `${report.sets.done} sur ${report.sets.total}` },
    { label: "Exercices à l'objectif", value: share(report.met) },
    { label: 'Volume soulevé', value: `${fmt(Math.round(report.volume / 100) / 10)} t` },
  ]

  return (
    <Page title={`Bilan de ${phase.name}`} actions={<><Link to={toSheet}><Button>Voir le tableur</Button></Link>{next}</>}>
      {report.sessions.done === 0 ? (
        <Empty title="Rien à comparer pour l'instant"><p>Le bilan se remplit dès la première séance faite dans ce cycle.</p></Empty>
      ) : (
        <>
          {report.sessions.done < report.sessions.total && (
            <p className="-mt-3 text-dim">Cycle pas terminé : {plural(report.sessions.total - report.sessions.done, 'séance')} sans série validée.</p>
          )}
          <dl className="grid grid-cols-2 gap-x-4 gap-y-5 md:grid-cols-4">
            {stats.map((s) => (
              <div key={s.label} className="flex flex-col-reverse gap-0.5">
                <dt className="text-sm text-dim">{s.label}</dt>
                <dd className="text-2xl font-bold">{s.value}</dd>
              </div>
            ))}
          </dl>
          {groups.map((g) => (
            <section key={g.title} className="flex flex-col gap-2">
              <h2 className="text-lg">{g.title}</h2>
              <ul className="flex flex-col divide-y divide-line rounded-lg bg-panel px-4">
                {g.rows.map((r) => (
                  <Line
                    key={r.row.key} r={r} tone={g.tone} name={lookup.exercises.get(r.exerciseId)?.name ?? 'Exercice'}
                    slot={sheet.slots.find((s) => s.key === r.row.slotKey)?.name ?? ''}
                  />
                ))}
              </ul>
            </section>
          ))}
          <p className="text-[13px] leading-relaxed text-dim">
            Évolution de la meilleure série entre la première et la dernière semaine faites, charge et reps comprises, décharges exclues. Charges dans l'unité du programme, poids du corps ajouté s'il compte.
          </p>
        </>
      )}
      {creating && (
        <CycleForm program={program} source={phase.id} onClose={() => setCreating(false)} onCreated={(cycle) => navigate(`/programs/${program.id}?cycle=${cycle}`)} />
      )}
    </Page>
  )
}

const show = (b: Best) => `${b.reps ?? '?'}${b.kg != null ? ` × ${fmt(b.kg)} kg` : ' reps'}`

function Line({ r, name, slot, tone }: { r: ReportRow; name: string; slot: string; tone: string }) {
  const behind = r.end?.score != null && r.planned?.score != null && r.end.score < r.planned.score * 0.995
  return (
    <li className="flex items-baseline justify-between gap-4 py-3">
      <div className="min-w-0">
        <p>{name} <span className="text-sm text-dim">{slot}</span></p>
        <p className="text-sm text-dim">
          {r.start && r.end
            ? <>
                {r.start.week === r.end.week ? `S${r.end.week + 1} : ${show(r.end)}` : `S${r.start.week + 1} : ${show(r.start)} → S${r.end.week + 1} : ${show(r.end)}`}
                {behind && <span className="text-warn">, prévu {show(r.planned!)}</span>}
              </>
            : 'Pas fait'}
        </p>
        {r.done > 0 && <p className="text-sm text-dim">À l'objectif {r.met} fois sur {r.done}</p>}
      </div>
      {r.gain != null && <span className={`shrink-0 text-lg font-bold ${tone}`}>{r.gain > 0.0005 ? '+' : r.gain < -0.0005 ? '−' : ''}{fmt(Math.abs(Math.round(r.gain * 1000) / 10))} %</span>}
    </li>
  )
}

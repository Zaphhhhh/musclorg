import { useMemo, useState, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Bar, BarChart, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { BodyWeightView } from '../components/BodyWeight'
import { DeletePerf, type Perf } from '../components/DeletePerf'
import { CloseIcon } from '../components/icons'
import { Button, Checkbox, Empty, GymLabel, IconButton, Page, Plate, Segmented, Select, ask } from '../components/ui'
import { fmt, fmtDate, fmtDuration, fromISO, plural, round, todayISO } from '../lib/format'
import { outingsOf, weeklySets, type Measure, type Outing } from '../lib/history'
import { estimate1RM } from '../lib/gyms'
import { summarize } from '../sheet/summary'
import { useSheet } from '../sheet/useSheet'
import { deleteLog } from '../store/actions'
import { groupBy, useGyms, useLookup, usePrograms, useTables } from '../store/hooks'
import { MUSCLE_GROUPS, muscleLabel, type Gym } from '../types/exercise'
import type { PhaseWithWeeks } from '../types/program'

const INK = '#efede7'
const DIM = '#a2a6a9'
const GRID = '#34383c'
const SURFACE = '#1b1d1f'
const MEASURES: Record<Measure, string> = { top: 'Charge max', rm: '1RM estimé', volume: 'Volume' }

export default function ProgressPage() {
  const [params, setParams] = useSearchParams()
  const asked = params.get('vue')
  const view = asked === 'journal' || asked === 'poids' ? asked : 'courbes'
  const lookup = useLookup()
  return (
    <Page title="Progrès">
      <div>
        <Segmented
          label="Affichage" value={view} onChange={(v) => setParams(v === 'courbes' ? {} : { vue: v }, { replace: true })}
          options={[{ value: 'courbes', label: 'Graphiques' }, { value: 'journal', label: 'Journal' }, { value: 'poids', label: 'Poids de corps' }]}
        />
      </div>
      {view === 'poids' ? <BodyWeightView /> : lookup.setsByLog.size === 0 ? (
        <Empty title="Pas encore de séance enregistrée">
          <p>Tes courbes démarrent dès ta première série validée en mode entraînement.</p>
          <Link to="/"><Button variant="primary">Voir la prochaine séance</Button></Link>
        </Empty>
      ) : view === 'journal' ? <Journal /> : <Charts />}
    </Page>
  )
}

function Charts() {
  const { exercises } = useTables()
  const lookup = useLookup()
  const programs = usePrograms()
  const gyms = useGyms()

  const done = useMemo(() => {
    const counts = new Map<string, number>()
    for (const sets of lookup.doneByBlock.values()) {
      for (const id of new Set(sets.map(lookup.exerciseOfSet))) counts.set(id, (counts.get(id) ?? 0) + 1)
    }
    return exercises.filter((e) => counts.has(e.id)).sort((a, b) => counts.get(b.id)! - counts.get(a.id)! || a.name.localeCompare(b.name))
  }, [exercises, lookup])

  // Fige au depart : supprimer une perf peut changer l'exercice le plus frequent,
  // le graphique ne doit pas sauter a un autre.
  const [picked, setPicked] = useState(done[0]?.id ?? '')
  const [measure, setMeasure] = useState<Measure>('top')
  const [cycleId, setCycleId] = useState('')
  const [converted, setConverted] = useState(true)
  const exercise = done.find((e) => e.id === picked) ?? done[0]
  const outings = useMemo(() => (exercise ? outingsOf(exercise.id, lookup) : []), [exercise, lookup])

  const cycles = programs.flatMap((p) =>
    p.phases
      .filter((ph) => ph.weeks.some((w) => w.sessions.some((s) => s.session_blocks.some((b) => b.exercise_id === exercise?.id))))
      .map((phase) => ({ phase, label: programs.length > 1 ? `${phase.name} (${p.name})` : phase.name }))
  )
  const cycle = cycles.find((c) => c.phase.id === cycleId)?.phase
  if (!exercise) return <p className="text-dim">Valide une série avec une charge pour voir ta courbe.</p>

  const sessionIds = cycle && new Set(cycle.weeks.flatMap((w) => w.sessions.map((s) => s.id)))
  const shown = sessionIds ? outings.filter((o) => sessionIds.has(o.sessionId)) : outings
  const hasConversion = gyms.some((g) => lookup.variantOf(exercise.id, g.id))
  const mode = hasConversion && !converted ? 'raw' : 'ref'

  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2">
        <Select label="Exercice" value={exercise.id} onChange={(e) => setPicked(e.target.value)} options={done.map((e) => ({ value: e.id, label: e.name }))} />
        <Select label="Période" value={cycle?.id ?? ''} onChange={(e) => setCycleId(e.target.value)} options={[{ value: '', label: 'Tout mon historique' }, ...cycles.map((c) => ({ value: c.phase.id, label: `Cycle : ${c.label}` }))]} />
      </div>
      <Stats outings={shown} />
      <section className="flex flex-col gap-4 rounded-lg bg-panel p-4 md:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg">{MEASURES[measure]}{measure === 'volume' ? ' par séance (kg × reps)' : ' par séance (kg)'}</h2>
          <Segmented<Measure>
            label="Mesure" value={measure} onChange={setMeasure}
            options={(Object.keys(MEASURES) as Measure[]).map((value) => ({ value, label: MEASURES[value] }))}
          />
        </div>
        {cycle
          ? <CycleChart key={cycle.id} phase={cycle} exerciseId={exercise.id} outings={shown} measure={measure} mode={mode} gyms={gyms} />
          : <HistoryChart outings={shown} measure={measure} mode={mode} gyms={gyms} />}
        {exercise.uses_bodyweight && (
          <p className="text-sm text-dim">
            {lookup.bodyWeightAt(todayISO()) != null
              ? 'Poids du corps compris, à la pesée la plus proche de chaque séance.'
              : <>Ton poids de corps manque : <Link to="/history?vue=poids" className="text-link underline">ajoute une pesée</Link> pour qu'il compte.</>}
          </p>
        )}
        {hasConversion && (
          <Checkbox label="Ramener toutes les salles aux charges du programme" checked={converted} onChange={setConverted} />
        )}
      </section>
      <WeeklyVolume />
    </>
  )
}

function Stats({ outings }: { outings: Outing[] }) {
  const tops = outings.map((o) => o.ref.top).filter((v) => v != null)
  const rms = outings.map((o) => o.ref.rm).filter((v) => v != null)
  const gain = rms.length > 1 ? rms[rms.length - 1] - rms[0] : null
  const items = [
    { label: 'Charge max', value: tops.length ? `${fmt(Math.max(...tops))} kg` : 'Aucune' },
    { label: 'Meilleur 1RM estimé', value: rms.length ? `${fmt(round(Math.max(...rms), 0.5))} kg` : 'Aucun' },
    { label: 'Évolution du 1RM', value: gain == null ? 'Dès 2 séances' : `${gain >= 0 ? '+' : '−'}${fmt(Math.abs(round(gain, 0.5)))} kg` },
    { label: 'Séances', value: String(outings.length) },
  ]
  return (
    <dl className="grid grid-cols-2 gap-x-4 gap-y-5 md:grid-cols-4">
      {items.map((i) => (
        <div key={i.label} className="flex flex-col-reverse gap-0.5">
          <dt className="text-sm text-dim">{i.label}</dt>
          <dd className="text-2xl font-bold">{i.value}</dd>
        </div>
      ))}
    </dl>
  )
}

interface Point {
  x: number
  title: string
  planned: number | null
  plannedText?: string
  value: number | null
  outings: Outing[]
  [series: `gym:${string}`]: number | null | undefined
}

function HistoryChart({ outings, measure, mode, gyms }: { outings: Outing[]; measure: Measure; mode: 'raw' | 'ref'; gyms: Gym[] }) {
  const points = outings
    .filter((o) => o[mode][measure] != null)
    .map((o) => ({
      x: fromISO(o.date).getTime(), title: fmtDate(o.date, { day: 'numeric', month: 'long', year: 'numeric' }),
      planned: null, value: o[mode][measure], outings: [o], [`gym:${o.gymId ?? ''}`]: o[mode][measure],
    }) as Point)
  return <Chart points={points} mode={mode} gyms={gyms} showPlan={false} />
}

// Dans un cycle, l'axe suit les semaines : la courbe prevue va jusqu'au bout,
// y compris ce qui n'est pas encore fait.
function CycleChart({ phase, exerciseId, outings, measure, mode, gyms }: {
  phase: PhaseWithWeeks; exerciseId: string; outings: Outing[]; measure: Measure; mode: 'raw' | 'ref'; gyms: Gym[]
}) {
  const { sheet, evaluator, lookup } = useSheet(phase)
  const heavy = lookup.exercises.get(exerciseId)?.uses_bodyweight
  const body = (heavy && lookup.bodyWeightAt(todayISO())) || 0
  if (!sheet || !evaluator) return null
  const points = sheet.weeks.map((week, w): Point => {
    const plans = sheet.rows
      .filter((r) => r.cells[w]?.exercise_id === exerciseId)
      .map((r) => evaluator.plannedSets(r.key, w))
      .filter((sets) => body > 0 || sets.some((s) => s.kg != null))
    const score = (planned: { kg: number | null; reps: number | null }[]) => {
      const sets = body ? planned.map((s) => ({ ...s, kg: (s.kg ?? 0) + body })) : planned
      if (measure === 'top') return Math.max(...sets.map((s) => s.kg ?? 0))
      if (measure === 'rm') return Math.max(...sets.map((s) => (s.kg != null ? (estimate1RM(s.kg, s.reps) ?? 0) : 0)))
      return sets.reduce((n, s) => n + (s.kg ?? 0) * (s.reps ?? 0), 0)
    }
    const best = plans.length ? plans.reduce((a, b) => (score(b) > score(a) ? b : a)) : null
    const ids = new Set(week.sessions.map((s) => s.id))
    const mine = outings.filter((o) => ids.has(o.sessionId) && o[mode][measure] != null)
    const top = mine.length ? mine.reduce((a, b) => (b[mode][measure]! > a[mode][measure]! ? b : a)) : null
    const perGym = Object.fromEntries(mine.map((o) => [`gym:${o.gymId ?? ''}`, Math.max(...mine.filter((m) => m.gymId === o.gymId).map((m) => m[mode][measure]!))]))
    return {
      x: w + 1, title: `Semaine ${w + 1}${week.is_deload ? ', décharge' : ''}`,
      planned: best ? score(best) || null : null, plannedText: best ? summarize(best) : undefined,
      value: top?.[mode][measure] ?? null, outings: mine, ...perGym,
    }
  })
  return <Chart points={points} mode={mode} gyms={gyms} showPlan weeks={sheet.weeks.length} />
}

function Chart({ points, mode, gyms, showPlan, weeks }: { points: Point[]; mode: 'raw' | 'ref'; gyms: Gym[]; showPlan: boolean; weeks?: number }) {
  const { logs, exercises, exerciseOfSet } = useLookup()
  const [doomed, setDoomed] = useState<Perf | null>(null)
  const used = [...new Set(points.flatMap((p) => p.outings.map((o) => o.gymId ?? '')))]
  const series = used.map((id) => {
    const gym = gyms.find((g) => g.id === id)
    return { id, name: gym?.name ?? 'Sans salle', color: gym?.color ?? INK }
  })
  if (!points.some((p) => p.value != null || p.planned != null)) return <p className="py-10 text-dim">Rien à tracer pour cette mesure.</p>

  const ticks = niceTicks(points)

  const tooltip = ({ active, payload }: { active?: boolean; payload?: readonly { payload?: unknown }[] }) => {
    const p = payload?.[0]?.payload as Point | undefined
    if (!active || !p) return null
    return (
      <div className="flex max-w-64 flex-col gap-1.5 rounded-md border border-line bg-bg px-3 py-2 text-sm">
        <p className="font-semibold">{p.title}</p>
        {p.plannedText && <p className="text-dim">Prévu : {p.plannedText}</p>}
        {p.outings.map((o) => (
          <div key={o.logId}>
            <p>{summarize(o.sets.map((s) => ({ reps: s.actual_reps, kg: s.actual_weight })))}</p>
            <p className="flex items-center gap-1.5 text-dim">
              {o.gymId && <GymLabel gym={gyms.find((g) => g.id === o.gymId)} />}
              {mode === 'ref' && o.ref.top !== o.raw.top && `= ${fmt(o.ref.top)} kg au programme`}
            </p>
          </div>
        ))}
        {!p.outings.length && <p className="text-dim">Pas encore fait</p>}
      </div>
    )
  }

  return (
    <figure className="flex flex-col gap-3">
      {(series.length > 1 || showPlan) && (
        <figcaption className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
          {series.map((s) => <span key={s.id} className="flex items-center gap-2"><Plate color={s.color} size={12} /> {s.name}</span>)}
          {showPlan && (
            <span className="flex items-center gap-2 text-dim">
              <svg width="22" height="4" aria-hidden><path d="M0 2h22" stroke={DIM} strokeWidth="2" strokeDasharray="5 4" /></svg> Prévu
            </span>
          )}
        </figcaption>
      )}
      <div className="h-72 md:h-80">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={points} margin={{ top: 12, right: 14, bottom: 0, left: 0 }}>
            <CartesianGrid stroke={GRID} vertical={false} />
            <XAxis
              dataKey="x" type="number" scale={weeks ? 'linear' : 'time'}
              domain={weeks ? [0.7, weeks + 0.3] : points.length > 1 ? ['dataMin', 'dataMax'] : [(v: number) => v - 864e5, (v: number) => v + 864e5]}
              ticks={weeks ? Array.from({ length: weeks }, (_, i) => i + 1) : undefined}
              tickFormatter={(v: number) => (weeks ? `S${v}` : new Date(v).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }))}
              padding={weeks ? undefined : { left: 14, right: 14 }}
              stroke={GRID} tick={{ fill: DIM, fontSize: 13 }} tickLine={false} minTickGap={28}
            />
            <YAxis domain={[ticks[0], ticks[ticks.length - 1]]} ticks={ticks} interval={0} width={46} axisLine={false} tickLine={false} tick={{ fill: DIM, fontSize: 13 }} tickFormatter={(v: number) => v.toLocaleString('fr-FR')} />
            <Tooltip content={tooltip} cursor={{ stroke: DIM, strokeWidth: 1 }} isAnimationActive={false} />
            {showPlan && <Line dataKey="planned" type="linear" stroke={DIM} strokeWidth={2} strokeDasharray="6 4" dot={false} activeDot={false} connectNulls isAnimationActive={false} />}
            {/* Converties, les salles forment une seule courbe ; brutes, elles ne sont pas comparables. */}
            {mode === 'ref' && <Line dataKey="value" type="linear" stroke={series.length === 1 ? series[0].color : INK} strokeWidth={2} dot={false} activeDot={false} connectNulls isAnimationActive={false} />}
            {series.map((s) => (
              <Line
                key={s.id} dataKey={`gym:${s.id}`} type="linear" connectNulls isAnimationActive={false}
                stroke={mode === 'ref' ? 'none' : s.color} strokeWidth={2}
                dot={{ r: 5, fill: s.color, stroke: SURFACE, strokeWidth: 2 }} activeDot={{ r: 7, fill: s.color, stroke: SURFACE, strokeWidth: 2 }}
              />
            ))}
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <DataTable summary="Voir les chiffres ou supprimer une perf" head={['', ...(showPlan ? ['Prévu'] : []), 'Réel', 'Salle']}>
        {points.map((p) => (
          <tr key={p.x}>
            <th scope="row" className="py-1.5 pr-4 text-left font-normal">{p.title}</th>
            {showPlan && <td className="pr-4 text-dim">{p.plannedText}</td>}
            <td className="pr-4">
              {p.outings.map((o) => (
                <span key={o.logId} className="flex items-center gap-1">
                  <Link className="underline" to={`/train/${o.sessionId}?date=${logs.get(o.logId)?.performed_on}`}>
                    {summarize(o.sets.map((s) => ({ reps: s.actual_reps, kg: s.actual_weight })))}
                  </Link>
                  <IconButton
                    label={`Supprimer la perf du ${fmtDate(o.date)}`}
                    onClick={() => setDoomed({ name: exercises.get(exerciseOfSet(o.sets[0]))?.name ?? 'cette perf', date: o.date, sets: o.sets })}
                  >
                    <CloseIcon size={16} />
                  </IconButton>
                </span>
              ))}
            </td>
            <td className="text-dim">{p.outings.map((o) => gyms.find((g) => g.id === o.gymId)?.name).filter(Boolean).join(', ')}</td>
          </tr>
        ))}
      </DataTable>
      {doomed && <DeletePerf perf={doomed} onClose={() => setDoomed(null)} />}
    </figure>
  )
}

// Echelle resserree autour des valeurs : partir de zero ecraserait la progression.
function niceTicks(points: Point[]): number[] {
  const values = points
    .flatMap((p) => [p.planned, ...Object.entries(p).filter(([k]) => k.startsWith('gym:')).map(([, v]) => v as number | null)])
    .filter((v) => v != null)
  const min = Math.min(...values)
  const max = Math.max(...values)
  const spread = Math.max(max - min, max * 0.05, 5)
  const step = [1, 2.5, 5, 10, 25, 50, 100, 250, 500, 1000, 2500].find((s) => spread / s <= 5) ?? 5000
  const from = Math.max(0, Math.floor((min - spread * 0.1) / step))
  const to = Math.ceil((max + spread * 0.1) / step)
  return Array.from({ length: to - from + 1 }, (_, i) => (from + i) * step)
}

function DataTable({ head, summary = 'Voir les chiffres', children }: { head: string[]; summary?: string; children: ReactNode }) {
  return (
    <details className="text-sm">
      <summary className="cursor-pointer py-1 text-dim">{summary}</summary>
      <div className="mt-2 max-h-80 overflow-auto">
        <table className="w-full">
          <thead><tr className="text-left text-dim">{head.map((h, i) => <th key={i} className="pr-4 pb-1 font-normal">{h}</th>)}</tr></thead>
          <tbody>{children}</tbody>
        </table>
      </div>
    </details>
  )
}

function WeeklyVolume() {
  const lookup = useLookup()
  const [group, setGroup] = useState('')
  const data = useMemo(() => weeklySets(lookup, group, 12, todayISO()), [lookup, group])
  const label = (iso: string) => fmtDate(iso, { day: 'numeric', month: 'short' })
  return (
    <section className="flex flex-col gap-4 rounded-lg bg-panel p-4 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg">Séries par semaine, 12 dernières semaines</h2>
        <div className="w-52">
          <Select aria-label="Muscle" value={group} onChange={(e) => setGroup(e.target.value)} options={[{ value: '', label: 'Tous les muscles' }, ...MUSCLE_GROUPS.map((g) => ({ value: g, label: muscleLabel(g) }))]} />
        </div>
      </div>
      <div className="h-52">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
            <CartesianGrid stroke={GRID} vertical={false} />
            <XAxis dataKey="week" tickFormatter={label} stroke={GRID} tick={{ fill: DIM, fontSize: 13 }} tickLine={false} minTickGap={16} />
            <YAxis width={36} axisLine={false} tickLine={false} allowDecimals={false} tick={{ fill: DIM, fontSize: 13 }} />
            <Tooltip
              cursor={{ fill: '#26292c' }} isAnimationActive={false}
              content={({ active, payload }) => {
                const p = payload?.[0]?.payload as { week: string; sets: number } | undefined
                return active && p ? (
                  <div className="rounded-md border border-line bg-bg px-3 py-2 text-sm">
                    <p className="font-semibold">{fmt(p.sets)} série{p.sets > 1 ? 's' : ''}</p>
                    <p className="text-dim">Semaine du {label(p.week)}</p>
                  </div>
                ) : null
              }}
            />
            <Bar dataKey="sets" fill="#338ced" maxBarSize={24} radius={[4, 4, 0, 0]} isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>
      </div>
      <DataTable head={['Semaine du', 'Séries']}>
        {data.map((d) => <tr key={d.week}><td className="py-1 pr-4">{label(d.week)}</td><td>{fmt(d.sets)}</td></tr>)}
      </DataTable>
    </section>
  )
}

function Journal() {
  const { workout_logs, sessions } = useTables()
  const lookup = useLookup()
  const gyms = useGyms()
  const [limit, setLimit] = useState(20)
  const [doomed, setDoomed] = useState<Perf | null>(null)
  const names = useMemo(() => new Map(sessions.map((s) => [s.id, s.name])), [sessions])
  const logs = useMemo(() => [...workout_logs].sort((a, b) => b.performed_on.localeCompare(a.performed_on)), [workout_logs])

  return (
    <div className="flex flex-col gap-3">
      {logs.slice(0, limit).map((log) => {
        const sets = (lookup.setsByLog.get(log.id) ?? []).filter((s) => s.completed).sort((a, b) => a.created_at.localeCompare(b.created_at) || a.set_index - b.set_index)
        const blocks = [...groupBy(sets, (s) => `${s.session_block_id}:${lookup.exerciseOfSet(s)}`)]
        const ratings = [['Intensité', log.intensity_rating], ['Durée', log.duration_rating], ['Exos', log.relevance_rating]].filter(([, v]) => v != null)
        const name = names.get(log.session_id) ?? 'Séance'
        return (
          <article key={log.id} className="flex flex-col gap-3 rounded-lg bg-panel p-4 md:p-5">
            <header className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <h2 className="text-lg">{name}</h2>
              <p className="flex flex-wrap items-center gap-x-3 text-sm text-dim">
                {log.gym_id && <GymLabel gym={gyms.find((g) => g.id === log.gym_id)} />}
                {log.duration_seconds != null && <span>{fmtDuration(log.duration_seconds)}</span>}
                <span>{fmtDate(log.performed_on, { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' })}</span>
              </p>
            </header>
            <ul className="flex flex-col gap-2 text-[15px]">
              {blocks.map(([key, list]) => {
                const exerciseId = lookup.exerciseOfSet(list[0])
                const label = lookup.variantOf(exerciseId, log.gym_id)?.name || lookup.exercises.get(exerciseId)?.name || 'Exercice'
                const instead = list[0].exercise_id ? lookup.exercises.get(lookup.exerciseOf.get(list[0].session_block_id) ?? '')?.name : null
                const rpes = list.map((s) => s.actual_rpe).filter((r) => r != null)
                const missed = list.some((s) => (s.actual_reps ?? 0) < (s.planned_reps ?? 0) || (s.actual_weight ?? 0) < (s.planned_weight ?? 0))
                return (
                  <li key={key} className="flex items-start gap-1">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-baseline justify-between gap-x-4">
                        <span>{label}{instead && <span className="text-sm text-dim"> à la place de {instead}</span>}</span>
                        <span className={missed ? 'text-warn' : ''}>
                          {list.some((s) => s.actual_reps != null) ? summarize(list.map((s) => ({ reps: s.actual_reps, kg: s.actual_weight }))) : 'Fait'}
                          {rpes.length > 0 && <span className="ml-2 text-sm text-dim">RPE {rpes.map(fmt).join('/')}</span>}
                          {missed && <span className="ml-2 text-sm text-dim">prévu {summarize(list.map((s) => ({ reps: s.planned_reps, kg: s.planned_weight })))}</span>}
                        </span>
                      </div>
                      {list.filter((s) => s.comment).map((s) => <p key={s.id} className="text-sm text-dim">Série {s.set_index + 1} : {s.comment}</p>)}
                    </div>
                    <IconButton className="-my-2 -mr-2" label={`Supprimer ${label} du ${fmtDate(log.performed_on)}`} onClick={() => setDoomed({ name: label, date: log.performed_on, sets: list })}>
                      <CloseIcon size={16} />
                    </IconButton>
                  </li>
                )
              })}
            </ul>
            <footer className="flex flex-wrap items-center justify-between gap-2 text-sm text-dim">
              <span>{ratings.map(([k, v]) => `${k} ${v}/10`).join(', ')}</span>
              <span className="flex gap-1">
                <Link to={`/train/${log.session_id}?date=${log.performed_on}`}><Button size="sm" variant="ghost">Modifier</Button></Link>
                <Button
                  size="sm" variant="ghost"
                  onClick={async () => {
                    if (await ask({ title: `Supprimer ${name} du ${fmtDate(log.performed_on)} ?`, body: `${plural(sets.length, 'série')} en moins dans ton historique. C'est définitif.`, action: 'Supprimer la séance' })) deleteLog(log.id)
                  }}
                >
                  Supprimer la séance
                </Button>
              </span>
            </footer>
          </article>
        )
      })}
      {logs.length > limit && <Button onClick={() => setLimit((n) => n + 20)}>Voir plus ancien</Button>}
      {doomed && <DeletePerf perf={doomed} onClose={() => setDoomed(null)} />}
    </div>
  )
}

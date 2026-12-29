import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { CheckIcon } from '../components/icons'
import { Button, Empty, GymLabel, Page, Plate, Segmented, Select } from '../components/ui'
import { getActiveProgram, isDone, lastGym, nextPlace, rememberGym, setActiveProgram, type Place } from '../lib/current'
import { fmt, fmtDate, plural } from '../lib/format'
import { toGym } from '../lib/gyms'
import { summarize } from '../sheet/summary'
import { useSheet } from '../sheet/useSheet'
import { useGyms, useLookup, usePrograms } from '../store/hooks'
import { DAYS_OF_WEEK, type ProgramWithTree } from '../types/program'
import { muscleLabel } from '../types/exercise'

export default function HomePage() {
  const programs = usePrograms()
  const lookup = useLookup()
  const [, refresh] = useState(0)
  const program = getActiveProgram(programs)

  if (!program || !program.phases.some((p) => p.weeks.some((w) => w.sessions.length))) {
    return (
      <Page title="Séance">
        <Empty title="Rien de prévu pour l'instant">
          <p>Monte un cycle dans le tableur : tes séances apparaîtront ici, prêtes à lancer.</p>
          <Link to={program ? `/programs/${program.id}` : '/programs'}>
            <Button variant="primary">{program ? 'Ouvrir le tableur' : 'Créer un programme'}</Button>
          </Link>
        </Empty>
      </Page>
    )
  }

  const { next, last } = nextPlace(program, lookup)
  return (
    <Page
      title="Séance"
      actions={
        programs.length > 1 && (
          <Select
            aria-label="Programme actif"
            value={program.id}
            onChange={(e) => {
              setActiveProgram(e.target.value)
              refresh((n) => n + 1)
            }}
            options={programs.map((p) => ({ value: p.id, label: p.name }))}
          />
        )
      }
    >
      {next ? (
        <NextSession key={next.session.id} place={next} />
      ) : (
        <Empty title={`${last?.phase.name ?? program.name} est terminé`}>
          <p>Toutes les séances sont faites. Prépare le cycle suivant : tu peux copier celui-ci en repartant de tes dernières perfs.</p>
          <Link to={`/programs/${program.id}`}><Button variant="primary">Préparer la suite</Button></Link>
        </Empty>
      )}
      {(next ?? last) && <WeekPanel program={program} place={(next ?? last)!} />}
    </Page>
  )
}

function NextSession({ place }: { place: Place }) {
  const navigate = useNavigate()
  const gyms = useGyms()
  const { sheet, evaluator, lookup } = useSheet(place.phase)
  const [gymId, setGymId] = useState<string>(() => gyms.find((g) => g.id === lastGym())?.id ?? gyms[0]?.id ?? '')
  const started = lookup.logsBySession.get(place.session.id)?.length
  const slot = sheet?.slots.find((s) => s.sessions[place.weekIndex]?.id === place.session.id)

  return (
    <section className="flex flex-col gap-5 rounded-lg bg-panel p-5 md:p-7">
      <div>
        <p className="text-dim">
          {place.phase.name}, semaine {place.weekIndex + 1}
          {place.week.is_deload && ' (décharge)'}
          {place.session.day_of_week && ` · ${DAYS_OF_WEEK[place.session.day_of_week - 1]}`}
        </p>
        <h2 className="wide mt-1 text-3xl font-extrabold md:text-4xl">{place.session.name}</h2>
      </div>

      {gyms.length > 0 && (
        <Segmented
          label="Salle du jour"
          value={gymId}
          onChange={(id) => {
            setGymId(id)
            rememberGym(id)
          }}
          options={gyms.map((g) => ({ value: g.id, label: <GymLabel gym={g} /> }))}
        />
      )}

      <ol className="flex flex-col divide-y divide-line">
        {slot?.rows.map((row) => {
          const block = row.cells[place.weekIndex]
          if (!block) return null
          const exercise = lookup.exercises.get(block.exercise_id)
          const variant = lookup.variantOf(block.exercise_id, gymId)
          const sets = evaluator!.plannedSets(row.key, place.weekIndex)
          return (
            <li key={row.key} className="flex items-baseline justify-between gap-4 py-2.5">
              <span className="min-w-0">
                <span className="block truncate">{variant?.name || exercise?.name || 'Exercice'}</span>
                {variant?.name && <span className="block truncate text-[13px] text-dim">à la place de {exercise?.name}</span>}
              </span>
              <span className="shrink-0 font-semibold">
                {block.no_sets_mode
                  ? `${block.duration_minutes ?? '?'} min`
                  : summarize(sets.map((s) => ({ reps: s.reps, kg: toGym(s.kg, variant) })))}
              </span>
            </li>
          )
        })}
      </ol>

      <Button
        variant="primary"
        size="lg"
        onClick={() => {
          rememberGym(gymId || null)
          navigate(`/train/${place.session.id}`)
        }}
      >
        {started ? 'Reprendre la séance' : 'Commencer la séance'}
      </Button>
      {gyms.length === 0 && (
        <p className="text-sm text-dim">
          Tu alternes entre plusieurs salles ?{' '}
          <Link to="/exercises?vue=salles" className="text-link underline">Ajoute-les</Link> pour convertir les charges.
        </p>
      )}
    </section>
  )
}

function WeekPanel({ program, place }: { program: ProgramWithTree; place: Place }) {
  const { sheet, evaluator, lookup } = useSheet(place.phase)
  const gyms = useGyms()

  const volume = useMemo(() => {
    const total = new Map<string, { planned: number; done: number }>()
    if (!sheet || !evaluator) return []
    for (const row of sheet.rows) {
      const block = row.cells[place.weekIndex]
      const exercise = block && lookup.exercises.get(block.exercise_id)
      if (!block || !exercise?.counts_in_volume || block.no_sets_mode) continue
      const planned = evaluator.cell(row.key, place.weekIndex, 'sets').value ?? 0
      const done = lookup.doneByBlock.get(block.id)?.length ?? 0
      const add = (group: string, factor: number) => {
        const t = total.get(group) ?? { planned: 0, done: 0 }
        total.set(group, { planned: t.planned + planned * factor, done: t.done + done * factor })
      }
      if (exercise.primary_muscle_group) add(exercise.primary_muscle_group, 1)
      for (const g of exercise.secondary_muscle_groups) add(g, 0.5)
    }
    return [...total].sort((a, b) => b[1].planned - a[1].planned)
  }, [sheet, evaluator, lookup, place.weekIndex])

  const max = Math.max(1, ...volume.map(([, v]) => Math.max(v.planned, v.done)))
  const sessions = place.week.sessions

  return (
    <div className="grid gap-6 md:grid-cols-2">
      <section className="flex flex-col gap-3">
        <div className="flex items-baseline justify-between">
          <h2 className="text-lg">Semaine {place.weekIndex + 1} sur {place.phase.weeks.length}</h2>
          <Link to={`/programs/${program.id}?cycle=${place.phase.id}`} className="text-sm text-link underline">Voir le tableur</Link>
        </div>
        <ul className="flex flex-col divide-y divide-line">
          {sessions.map((s) => {
            const log = lookup.logsBySession.get(s.id)?.[0]
            const done = isDone(s, lookup)
            const gym = gyms.find((g) => g.id === log?.gym_id)
            return (
              <li key={s.id}>
                <Link to={`/train/${s.id}${done && log ? `?date=${log.performed_on}` : ''}`} className="flex min-h-13 items-center gap-3 hover:text-link">
                  <span className={`grid size-6 place-items-center rounded-full border ${done ? 'border-good text-good' : 'border-line text-transparent'}`}>
                    <CheckIcon size={14} />
                  </span>
                  <span className="flex-1 truncate">{s.name}</span>
                  <span className="flex items-center gap-2 text-sm text-dim">
                    {done && log
                      ? <>{gym && <Plate color={gym.color} size={12} />}{fmtDate(log.performed_on)}</>
                      : s.day_of_week ? DAYS_OF_WEEK[s.day_of_week - 1] : plural(s.session_blocks.length, 'exo')}
                  </span>
                </Link>
              </li>
            )
          })}
        </ul>
      </section>

      {volume.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="text-lg">Séries par muscle cette semaine</h2>
          <ul className="flex flex-col gap-2">
            {volume.map(([group, v]) => (
              <li key={group} className="grid grid-cols-[7.5rem_1fr_4rem] items-center gap-3 text-sm">
                <span className="truncate">{muscleLabel(group)}</span>
                <span className="relative h-2.5 rounded-r-sm bg-raised" style={{ width: `${(Math.max(v.planned, v.done) / max) * 100}%` }}>
                  <span className="absolute inset-y-0 left-0 rounded-r-sm bg-good" style={{ width: `${(v.done / Math.max(v.planned, v.done, 0.5)) * 100}%` }} />
                </span>
                <span className="text-right text-dim"><span className="text-ink">{fmt(v.done)}</span> / {fmt(v.planned)}</span>
              </li>
            ))}
          </ul>
          <p className="text-[13px] text-dim">Séries faites sur séries prévues. Un muscle secondaire compte pour une demi-série.</p>
        </section>
      )}
    </div>
  )
}

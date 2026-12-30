import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { ExercisePicker } from '../components/ExercisePicker'
import { BackIcon, CheckIcon, MinusIcon, MuteIcon, NoteIcon, PlusIcon, SoundIcon, SwapIcon } from '../components/icons'
import { Button, Empty, IconButton, Modal, Page, GymLabel, Plate, Select } from '../components/ui'
import { lastGym, rememberGym } from '../lib/current'
import { fmt, fmtClock, fmtDate, fmtDuration, parseNum, todayISO } from '../lib/format'
import { recentOutings } from '../lib/history'
import { DEFAULT_STEP, logRefWeight, toGym } from '../lib/gyms'
import { exerciseIn, optionsOf } from '../lib/options'
import { rememberSound, scheduleChime, soundOn, unlockSound } from '../lib/sound'
import { warmupSets } from '../lib/warmup'
import { optionSets } from '../sheet/optionLoad'
import { summarize } from '../sheet/summary'
import { useSheet } from '../sheet/useSheet'
import { ensureLog, saveSet, updateExercise, updateLog } from '../store/actions'
import { groupBy, useGyms, usePrograms, type Lookup } from '../store/hooks'
import type { PlannedSet } from '../sheet/evaluate'
import type { Exercise, ExerciseVariant, Gym } from '../types/exercise'
import type { PhaseWithWeeks, SessionBlock } from '../types/program'
import type { SetLog } from '../types/workoutLog'

interface Step {
  block: SessionBlock
  exercise: Exercise | undefined // celui du jour, remplacement compris
  replaces: string | null // nom de l'exercice principal quand un autre prend sa place
  options: { id: string; name: string }[] // principal compris, vide s'il est seul
  name: string
  original: string | null // nom au programme quand la salle a sa propre version
  variant: ExerciseVariant | null
  // `lastKg` : pour un remplacant, sans objectif, la derniere charge connue
  sets: (PlannedSet & { gymKg: number | null; lastKg: number | null })[]
}

interface Timer {
  date: string
  startedAt: number
  rest: { from: number; seconds: number; pausedAt: number | null } | null
}

const timerKey = (sessionId: string) => `musclorg:chrono:${sessionId}`
const MAX_SESSION = 6 * 3600_000

// Reprend le chrono apres un rechargement, meme passe minuit.
function readTimer(sessionId: string): Timer | null {
  try {
    const t = JSON.parse(localStorage.getItem(timerKey(sessionId)) ?? 'null') as Timer | null
    return t && Date.now() - t.startedAt < MAX_SESSION ? t : null
  } catch {
    return null
  }
}

// Remplacements du jour. Une fois une serie validee ils sont aussi en base ;
// d'ici la ils survivent a un rechargement de la page.
const swapKey = (sessionId: string, date: string) => `musclorg:remplace:${sessionId}:${date}`
function readSwaps(key: string): Record<string, string> {
  try {
    return (JSON.parse(localStorage.getItem(key) ?? 'null') as Record<string, string> | null) ?? {}
  } catch {
    return {}
  }
}

export default function TrainPage() {
  const { sessionId = '' } = useParams()
  const programs = usePrograms()
  for (const program of programs) {
    for (const phase of program.phases) {
      const week = phase.weeks.findIndex((w) => w.sessions.some((s) => s.id === sessionId))
      if (week >= 0) return <Training key={sessionId} programId={program.id} phase={phase} week={week} sessionId={sessionId} />
    }
  }
  return (
    <Page title="Séance introuvable">
      <Link to="/"><Button>Retour à l'accueil</Button></Link>
    </Page>
  )
}

function Training({ programId, phase, week, sessionId }: { programId: string; phase: PhaseWithWeeks; week: number; sessionId: string }) {
  const { sheet, evaluator, lookup } = useSheet(phase)
  const gyms = useGyms()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const [timer, setTimerState] = useState<Timer | null>(() => readTimer(sessionId))
  const date = params.get('date') ?? timer?.date ?? todayISO()
  const live = date === todayISO() || date === timer?.date

  const log = lookup.logsBySession.get(sessionId)?.find((l) => l.performed_on === date) ?? null
  const [pickedGym, setPickedGym] = useState<string | null>(() => gyms.find((g) => g.id === lastGym())?.id ?? gyms[0]?.id ?? null)
  const gymId = log ? log.gym_id : pickedGym
  const gym = gyms.find((g) => g.id === gymId) ?? null

  const setTimer = (t: Timer | null) => {
    setTimerState(t)
    if (t) localStorage.setItem(timerKey(sessionId), JSON.stringify(t))
    else localStorage.removeItem(timerKey(sessionId))
  }

  const [swaps, setSwaps] = useState(() => readSwaps(swapKey(sessionId, date)))
  const swapFor = (blockId: string, exerciseId: string) => {
    const next = { ...swaps, [blockId]: exerciseId }
    setSwaps(next)
    localStorage.setItem(swapKey(sessionId, date), JSON.stringify(next))
  }
  const [swapping, setSwapping] = useState(false)
  const [seenGym, setSeenGym] = useState('') // salle des dernieres perfs affichees

  const slot = sheet?.slots.find((s) => s.sessions[week]?.id === sessionId)
  const logId = log?.id
  const steps = useMemo<Step[]>(
    () =>
      (slot?.rows ?? []).flatMap((row): Step[] => {
        const block = row.cells[week]
        if (!block || !evaluator || !sheet) return []
        const latest = ((logId && lookup.setsByLog.get(logId)) || [])
          .filter((s) => s.completed && s.session_block_id === block.id)
          .reduce<SetLog | null>((a, s) => (!a || s.set_index > a.set_index ? s : a), null)
        const exerciseId = swaps[block.id] ?? (latest ? (latest.exercise_id ?? block.exercise_id) : exerciseIn(block, gymId))
        const exercise = lookup.exercises.get(exerciseId)
        const variant = lookup.variantOf(exerciseId, gymId)
        const name = exercise?.name ?? 'Exercice'
        const others = optionsOf(block)
        const options = (others.length ? [block.exercise_id, ...others.map((a) => a.exercise_id)] : [])
          .map((id) => ({ id, name: lookup.variantOf(id, gymId)?.name || lookup.exercises.get(id)?.name || 'Exercice' }))
        const base = { block, options, exercise, variant, name: variant?.name || name, original: variant?.name ? name : null }
        const planned = evaluator.plannedSets(row.key, week)
        if (exerciseId === block.exercise_id) {
          return [{ ...base, replaces: null, sets: planned.map((s) => ({ ...s, gymKg: toGym(s.kg, variant), lastKg: null })) }]
        }
        const replaces = lookup.exercises.get(block.exercise_id)?.name ?? 'Exercice'
        const own = optionSets({ sheet, evaluator, lookup, row, week, exerciseId, date })
        if (own.some((s) => s.kg != null)) {
          return [{ ...base, replaces, sets: own.map((s) => ({ ...s, gymKg: toGym(s.kg, variant), lastKg: null })) }]
        }
        // La charge prevue valait pour l'autre exercice : on garde les reps.
        const before = recentOutings({ ...block, exercise_id: exerciseId }, date, lookup)[0]
        const from = lookup.variantOf(exerciseId, before?.gymId)
        const known = (i: number) => {
          const s = before?.sets.find((x) => x.set_index === i) ?? before?.sets[before.sets.length - 1]
          return s ? toGym(logRefWeight(s, from), variant) : null
        }
        return [{
          ...base, replaces,
          sets: planned.map((s, i) => ({ ...s, kg: null, gymKg: null, lastKg: known(i) })),
        }]
      }),
    [sheet, slot, week, evaluator, lookup, gymId, logId, swaps, date]
  )
  const logged = useMemo(() => {
    const map = new Map<string, SetLog>()
    for (const s of (log && lookup.setsByLog.get(log.id)) ?? []) map.set(`${s.session_block_id}:${s.set_index}`, s)
    return map
  }, [log, lookup])
  const setOf = (step: Step, i: number) => logged.get(`${step.block.id}:${i}`)
  const total = (step: Step) => (step.block.no_sets_mode ? 1 : step.sets.length)
  const doneIn = (step: Step) => Array.from({ length: total(step) }, (_, i) => setOf(step, i)).filter((s) => s?.completed).length

  const [index, setIndex] = useState(() => {
    const at = steps.findIndex((s) => doneIn(s) < total(s))
    return at < 0 ? 0 : at
  })
  const [finished, setFinished] = useState(false)
  useWakeLock(live && !finished)
  useEffect(() => {
    document.addEventListener('click', unlockSound)
    return () => document.removeEventListener('click', unlockSound)
  }, [])

  if (!sheet || !slot) return null
  if (!steps.length) {
    return (
      <Page title={slot.name}>
        <Empty title="Cette séance est vide">
          <p>Ajoute ses exercices dans le tableur.</p>
          <Link to={`/programs/${programId}?cycle=${phase.id}`}><Button variant="primary">Ouvrir le tableur</Button></Link>
        </Empty>
      </Page>
    )
  }

  const step = steps[Math.min(index, steps.length - 1)]
  const current = Array.from({ length: total(step) }, (_, i) => i).findIndex((i) => !setOf(step, i)?.completed)
  const allDone = steps.every((s) => doneIn(s) >= total(s))

  const chooseGym = (id: string | null) => {
    setPickedGym(id)
    // Ailleurs, l'option de cette salle reprend la main sur les exos pas commences.
    const kept = Object.fromEntries(Object.entries(swaps).filter(([blockId, exerciseId]) => {
      const s = steps.find((x) => x.block.id === blockId)
      return !s || doneIn(s) > 0 || !s.options.some((o) => o.id === exerciseId)
    }))
    setSwaps(kept)
    localStorage.setItem(swapKey(sessionId, date), JSON.stringify(kept))
    rememberGym(id)
    if (log) updateLog(log.id, { gym_id: id })
  }

  const validate = (i: number, reps: number | null, kg: number | null, rpe: number | null = null) => {
    const current = ensureLog(sessionId, date, gymId)
    const plan = step.sets[i] as Step['sets'][number] | undefined
    const wasDone = setOf(step, i)?.completed
    saveSet(current, step.block.id, i, {
      completed: true, actual_reps: reps, actual_weight: kg, actual_rpe: rpe,
      // L'objectif est fige a la premiere validation : corriger une serie plus
      // tard ne doit pas la comparer a une formule modifiee depuis.
      ...(wasDone ? {} : {
        planned_reps: plan?.reps ?? null, planned_weight: plan?.gymKg ?? null, planned_ref_weight: plan?.kg ?? null,
        exercise_id: step.replaces && step.exercise ? step.exercise.id : null,
      }),
    })
    if (!live || wasDone) return
    const isLast = doneIn(step) + 1 >= total(step)
    setTimer({
      date,
      startedAt: timer?.startedAt ?? Date.now(),
      rest: allButOneDone(steps, doneIn, total) ? null : { from: Date.now(), seconds: step.block.rest_seconds ?? 180, pausedAt: null },
    })
    if (isLast) {
      const later = [...steps.slice(index + 1), ...steps.slice(0, index)].find((s) => doneIn(s) < total(s))
      if (later) setIndex(steps.indexOf(later))
    }
  }

  const finish = () => {
    if (live && log && timer) updateLog(log.id, { duration_seconds: Math.round((Date.now() - timer.startedAt) / 1000) })
    setTimer(null)
    setFinished(true)
    window.scrollTo(0, 0)
  }

  if (finished) {
    return <Summary steps={steps} setOf={setOf} logId={log?.id ?? null} gymId={gymId} lookup={lookup} title={slot.name} programUrl={`/programs/${programId}?cycle=${phase.id}`} />
  }

  return (
    <div className="mx-auto flex min-h-dvh max-w-2xl flex-col">
      <header className="sticky top-0 z-20 border-b border-line bg-bg pt-[env(safe-area-inset-top)]">
        <div className="flex h-14 items-center gap-2 px-2">
          <IconButton label="Quitter la séance" onClick={() => navigate(-1)}><BackIcon /></IconButton>
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-[15px]">{slot.name}</h1>
            <p className="truncate text-[13px] text-dim">
              {live ? `${phase.name}, semaine ${week + 1}` : fmtDate(date, { weekday: 'long', day: 'numeric', month: 'long' })}
            </p>
          </div>
          {live && timer && <Clock from={timer.startedAt} />}
          <GymPicker gyms={gyms} gym={gym} onPick={chooseGym} />
        </div>
        <ol className="flex gap-1 no-bar overflow-x-auto px-3 pb-3">
          {steps.map((s, i) => {
            const done = doneIn(s)
            const n = total(s)
            return (
              <li key={s.block.id} className="min-w-16 flex-1">
                <button
                  type="button" onClick={() => setIndex(i)} aria-current={i === index ? 'step' : undefined}
                  aria-label={`${s.name}, ${done} sur ${n}`}
                  className="flex w-full flex-col gap-1.5 text-left"
                >
                  <span className={`narrow block truncate text-xs ${i === index ? 'font-semibold text-ink' : 'text-dim'}`}>{s.name}</span>
                  <span className="flex gap-0.5">
                    {Array.from({ length: Math.max(n, 1) }, (_, k) => (
                      <span key={k} className={`h-1.5 flex-1 rounded-xs ${k < done ? 'bg-good' : i === index ? 'bg-dim/50' : 'bg-line'}`} />
                    ))}
                  </span>
                </button>
              </li>
            )
          })}
        </ol>
      </header>

      <main className="flex flex-1 flex-col gap-5 px-4 pt-5 pb-44">
        <ExerciseHead
          step={step} gym={gym} onSwap={() => setSwapping(true)}
          onRestore={() => swapFor(step.block.id, exerciseIn(step.block, gymId))} onOption={(id) => swapFor(step.block.id, id)}
        />
        {!step.block.no_sets_mode && doneIn(step) === 0 && <Warmup key={`${step.block.id}:${step.exercise?.id}`} step={step} />}
        <Recent key={`${step.block.id}:${step.exercise?.id}:${seenGym}`} step={step} place={seenGym} onPlace={setSeenGym} gym={gym} gyms={gyms} date={date} lookup={lookup} current={current < 0 ? null : current} />
        {step.block.no_sets_mode ? (
          <div className="flex flex-col items-start gap-4">
            <p className="wide text-6xl font-extrabold">{step.block.duration_minutes ? `${fmt(step.block.duration_minutes)} min` : 'Durée libre'}</p>
            {setOf(step, 0)?.completed
              ? <p className="flex items-center gap-2 text-good"><CheckIcon /> Fait</p>
              : <Button variant="primary" size="lg" className="w-full" onClick={() => validate(0, null, null)}>C'est fait</Button>}
          </div>
        ) : (
          <SetList
            key={`${step.block.id}:${step.exercise?.id}:${gymId}:${date}`}
            step={step} lookup={lookup} setOf={(i) => setOf(step, i)} onValidate={validate}
            onNote={(i, comment) => {
              const current = ensureLog(sessionId, date, gymId)
              saveSet(current, step.block.id, i, { comment })
            }}
          />
        )}
      </main>

      {swapping && (
        <ExercisePicker
          title={`Remplacer ${step.replaces ?? step.name} aujourd'hui`} near={lookup.exercises.get(step.block.exercise_id)?.primary_muscle_group}
          exclude={step.exercise?.id} onClose={() => setSwapping(false)} onPick={(e) => swapFor(step.block.id, e.id)}
        />
      )}

      <footer className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-panel pb-[env(safe-area-inset-bottom)]">
        <div className="mx-auto max-w-2xl px-4 py-3">
          {live && timer?.rest && !allDone ? (
            <Rest rest={timer.rest} onChange={(rest) => setTimer({ ...timer, rest })} />
          ) : (
            <Button variant={allDone ? 'primary' : 'secondary'} size="lg" className="w-full" disabled={!log} onClick={finish}>
              {allDone ? 'Terminer la séance' : live ? 'Terminer maintenant' : 'Voir le bilan'}
            </Button>
          )}
        </div>
      </footer>
    </div>
  )
}

const allButOneDone = (steps: Step[], done: (s: Step) => number, total: (s: Step) => number) =>
  steps.reduce((n, s) => n + total(s) - done(s), 0) <= 1

function ExerciseHead({ step, gym, onSwap, onRestore, onOption }: {
  step: Step; gym: Gym | null; onSwap: () => void; onRestore: () => void; onOption: (exerciseId: string) => void
}) {
  const isOption = step.options.some((o) => o.id === step.exercise?.id)
  const planKg = step.sets.reduce<number | null>((m, s) => (s.kg != null && (m == null || s.kg > m) ? s.kg : m), null)
  const hereKg = toGym(planKg, step.variant)

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-start justify-between gap-3">
        <h2 className="wide min-w-0 text-2xl leading-tight font-extrabold md:text-3xl">{step.name}</h2>
        <Button size="sm" onClick={onSwap}><SwapIcon size={16} /> Remplacer</Button>
      </div>
      {step.options.length > 0 && (
        <div role="radiogroup" aria-label="Option d'exercice" className="my-1 flex flex-wrap gap-2">
          {step.options.map((o) => {
            const on = o.id === step.exercise?.id
            return (
              <button
                key={o.id} type="button" role="radio" aria-checked={on} onClick={() => onOption(o.id)}
                className={`min-h-11 rounded-md px-3 py-1.5 text-left text-[15px] leading-tight ${on ? 'bg-raised font-semibold' : 'border border-line text-dim'}`}
              >
                {o.name}
              </button>
            )
          })}
        </div>
      )}
      {step.replaces && !isOption ? (
        <p className="text-[15px] text-dim">
          Remplace {step.replaces} aujourd'hui, ton programme ne change pas.{' '}
          <button type="button" className="py-1 text-link underline" onClick={onRestore}>Annuler</button>
        </p>
      ) : step.original && <p className="text-dim">À la place de {step.original}</p>}
      {step.variant && planKg != null && hereKg !== planKg && (
        <p className="flex items-center gap-2 text-[15px]">
          {gym && <Plate color={gym.color} />} {fmt(planKg)} kg au programme = {fmt(hereKg)} kg ici
        </p>
      )}
    </div>
  )
}

// Montee en charge avant la premiere serie. Rien n'est enregistre : ces series
// ne comptent ni dans le volume ni dans les progressions.
function Warmup({ step }: { step: Step }) {
  const [done, setDone] = useState<number[]>([])
  const { exercise } = step
  // Au poids du corps, un pourcentage du lest ne prepare a rien.
  if (!exercise || exercise.uses_bodyweight) return null
  const top = Math.max(0, ...step.sets.map((s) => s.gymKg ?? s.lastKg ?? 0))
  const sets = warmupSets(exercise.warmup_config, top, step.variant?.increment ?? DEFAULT_STEP)
  if (!sets.length) return null
  if (!exercise.warmup_enabled) {
    return (
      <Button size="sm" variant="ghost" className="-my-2 -ml-3 self-start" onClick={() => updateExercise(exercise.id, { warmup_enabled: true })}>
        <PlusIcon size={16} /> Séries d'échauffement
      </Button>
    )
  }
  return (
    <section aria-label="Échauffement" className="flex flex-col gap-2">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-normal text-dim">Échauffement</h3>
        <button type="button" className="py-1 text-sm text-dim underline hover:text-ink" onClick={() => updateExercise(exercise.id, { warmup_enabled: false })}>Ne plus proposer</button>
      </div>
      <ul className="flex flex-wrap gap-2">
        {sets.map((s, i) => {
          const on = done.includes(i)
          return (
            <li key={i}>
              <button
                type="button" aria-pressed={on} onClick={() => setDone(on ? done.filter((x) => x !== i) : [...done, i])}
                className={`flex h-11 items-center gap-2 rounded-md px-3 text-[15px] ${on ? 'bg-panel text-dim' : 'bg-raised'}`}
              >
                {on && <span className="text-good"><CheckIcon size={16} /></span>}
                {s.reps} × {fmt(s.kg)} kg
              </button>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

// Par defaut les deux dernieres semaines, toutes salles ; ou les dernieres fois
// dans une salle choisie, avec les charges de la-bas. Serie par serie : la colonne de la serie en
// cours est mise en avant pour comparer d'un coup d'oeil.
const NO_GYM = 'sans'
const PER_GYM = 3

function Recent({ step, place, onPlace, gym, gyms, date, lookup, current }: {
  step: Step; place: string; onPlace: (id: string) => void; gym: Gym | null; gyms: Gym[]; date: string; lookup: Lookup; current: number | null
}) {
  const exerciseId = step.exercise?.id ?? step.block.exercise_id
  const [more, setMore] = useState(0)
  const { all, lately } = useMemo(() => {
    const block = { ...step.block, exercise_id: exerciseId }
    return { all: recentOutings(block, date, lookup, Infinity), lately: recentOutings(block, date, lookup).length }
  }, [step.block, exerciseId, date, lookup])
  if (!all.length) return null
  const matching = place ? all.filter((o) => (o.gymId ?? NO_GYM) === place) : all
  const outings = matching.slice(0, (place ? PER_GYM : lately) + more)
  if (step.block.no_sets_mode) {
    return <p className="text-[15px] text-dim">Déjà fait : {outings.map((o) => fmtDate(o.date, { day: 'numeric', month: 'short' })).join(', ')}</p>
  }

  const rows = outings.map((o) => {
    const elsewhere = !place && o.gymId !== (gym?.id ?? null)
    const from = lookup.variantOf(exerciseId, o.gymId)
    const sets = new Map(o.sets.map((s) => [s.set_index, {
      reps: s.actual_reps,
      kg: elsewhere ? toGym(logRefWeight(s, from), step.variant) : s.actual_weight,
      converted: elsewhere && toGym(logRefWeight(s, from), step.variant) !== s.actual_weight,
      missed: (s.actual_reps ?? 0) < (s.planned_reps ?? 0) || (s.actual_weight ?? 0) < (s.planned_weight ?? 0),
      note: s.comment,
    }]))
    return { ...o, sets, gym: gyms.find((g) => g.id === o.gymId) }
  })
  const columns = Math.max(step.sets.length, ...rows.flatMap((r) => [...r.sets.keys()].map((i) => i + 1)))
  const notes = rows.flatMap((r) => [...r.sets].flatMap(([i, s]) => (s.note ? [{ key: `${r.key}:${i}`, date: r.date, i, note: s.note }] : [])))
  const converted = rows.some((r) => [...r.sets.values()].some((s) => s.converted))

  return (
    <section aria-label="Dernières séances" className="flex flex-col gap-1.5">
      {(place !== '' || gyms.length > 1 || new Set(all.map((o) => o.gymId)).size > 1) && (
        <Select
          aria-label="Voir les perfs de" value={place} onChange={(e) => onPlace(e.target.value)}
          options={[
            { value: '', label: 'Perfs de toutes les salles' },
            ...gyms.map((g) => ({ value: g.id, label: `Perfs à ${g.name}` })),
            ...(place === NO_GYM || all.some((o) => !o.gymId) ? [{ value: NO_GYM, label: 'Perfs sans salle' }] : []),
          ]}
        />
      )}
      {!outings.length && <p className="text-[15px] text-dim">Jamais fait dans cette salle.</p>}
      {outings.length > 0 && <div className="no-bar overflow-x-auto">
        <table className="w-full border-collapse text-[15px]">
          <thead>
            <tr className="text-xs text-dim">
              <th scope="col" className="py-1 pr-2 text-left font-normal">{place || more ? 'Dernières fois' : '2 dernières semaines'}</th>
              {Array.from({ length: columns }, (_, i) => (
                <th key={i} scope="col" className={`rounded-t-md px-1.5 font-normal ${i === current ? 'bg-panel text-ink' : ''}`}><span className="sr-only">Série </span>{i + 1}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key} className="border-t border-line">
                <th scope="row" className="py-1.5 pr-2 text-left font-normal whitespace-nowrap text-dim">
                  <span className="inline-flex items-center gap-1.5">
                    {fmtDate(r.date, { day: 'numeric', month: 'short' })}
                    {r.gym && <span title={r.gym.name}><Plate color={r.gym.color} size={12} /><span className="sr-only">{r.gym.name}</span></span>}
                  </span>
                </th>
                {Array.from({ length: columns }, (_, i) => {
                  const s = r.sets.get(i)
                  return (
                    <td key={i} className={`px-1.5 text-center whitespace-nowrap ${i === current ? 'bg-panel font-semibold' : ''} ${s?.missed ? 'text-warn' : ''}`}>
                      {s ? `${s.reps ?? '?'}${s.kg != null ? `×${fmt(s.kg)}` : ''}` : <span className="text-dim/50">·</span>}
                      {s?.missed && <span className="sr-only"> sous l'objectif</span>}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>}
      {matching.length > outings.length && (
        <button type="button" className="self-start py-1 text-sm text-link underline" onClick={() => setMore(more + 5)}>Voir les séances d'avant</button>
      )}
      {place !== '' && place !== (gym?.id ?? NO_GYM) && outings.length > 0 && <p className="text-[13px] text-dim">Reps × kg, charges de cette salle, sans conversion.</p>}
      {converted && <p className="text-[13px] text-dim">Reps × kg, converti pour cette salle.</p>}
      {notes.map((n) => (
        <p key={n.key} className="text-[13px] text-dim">{fmtDate(n.date, { day: 'numeric', month: 'short' })}, série {n.i + 1} : <span className="text-ink">{n.note}</span></p>
      ))}
    </section>
  )
}

function SetList({ step, lookup, setOf, onValidate, onNote }: {
  step: Step
  lookup: Lookup
  setOf: (i: number) => SetLog | undefined
  onValidate: (i: number, reps: number | null, kg: number | null, rpe: number | null) => void
  onNote: (i: number, comment: string | null) => void
}) {
  const [extra, setExtra] = useState(0)
  const [editing, setEditing] = useState<number | null>(null)
  const [noting, setNoting] = useState<number | null>(null)
  let loggedMax = 0
  for (let i = 0; i < 40; i++) if (setOf(i)?.completed) loggedMax = i + 1
  const count = Math.max(step.sets.length, loggedMax) + extra
  const firstOpen = Array.from({ length: count }, (_, i) => i).find((i) => !setOf(i)?.completed)
  const active = editing ?? firstOpen

  return (
    <div className="flex flex-col gap-2">
      <ol className="flex flex-col gap-2">
        {Array.from({ length: count }, (_, i) => {
          const plan = step.sets[i] as Step['sets'][number] | undefined
          const saved = setOf(i)
          const isOther = (s: SetLog | undefined) => !!s?.completed && lookup.exerciseOfSet(s) !== step.exercise?.id
          const before = i > 0 && !isOther(setOf(i - 1)) ? setOf(i - 1) : undefined
          if (i === active) {
            // Charge changee a la serie d'avant : on la garde, sauf si
            // l'objectif de cette serie est lui-meme different.
            const keep = before?.completed && (!plan || (plan.gymKg === step.sets[i - 1]?.gymKg && plan.lastKg === step.sets[i - 1]?.lastKg)) ? before.actual_weight : null
            return (
              <li key={i}>
                <SetEditor
                  key={`${i}:${saved?.completed}`}
                  number={i + 1} plan={plan} step={step.variant?.increment ?? DEFAULT_STEP}
                  reps={saved?.actual_reps ?? plan?.reps ?? before?.actual_reps ?? null}
                  kg={saved?.completed ? saved.actual_weight : (keep ?? plan?.gymKg ?? plan?.lastKg ?? before?.actual_weight ?? null)}
                  rpe={saved?.actual_rpe ?? null}
                  isEdit={!!saved?.completed}
                  onValidate={(reps, kg, rpe) => {
                    onValidate(i, reps, kg, rpe)
                    setEditing(null)
                    if (i >= step.sets.length) setExtra(0)
                  }}
                />
              </li>
            )
          }
          const missed =
            saved?.completed &&
            ((saved.actual_reps ?? 0) < (saved.planned_reps ?? 0) || (saved.actual_weight ?? 0) < (saved.planned_weight ?? 0))
          return (
            <li key={i} className="flex min-h-13 items-center gap-3 rounded-md bg-panel pr-1 pl-4">
              <button type="button" className="flex min-w-0 flex-1 items-center gap-3 self-stretch text-left" onClick={() => setEditing(i)}>
                <span className="w-5 text-dim">{i + 1}</span>
                {saved?.completed ? (
                  <>
                    <span className={missed ? 'text-warn' : 'text-good'}><CheckIcon size={18} /></span>
                    <span className="font-semibold whitespace-nowrap">{saved.actual_reps ?? '?'} reps{saved.actual_weight != null && ` à ${fmt(saved.actual_weight)} kg`}</span>
                    {saved.actual_rpe != null && <span className="text-sm whitespace-nowrap text-dim">RPE {fmt(saved.actual_rpe)}</span>}
                    {isOther(saved) && <span className="min-w-0 truncate text-sm text-dim">{lookup.exercises.get(lookup.exerciseOfSet(saved))?.name}</span>}
                    {missed && <span className="text-sm text-dim">prévu {saved.planned_reps}{saved.planned_weight != null && ` à ${fmt(saved.planned_weight)}`}</span>}
                  </>
                ) : (
                  <span className="text-dim">{plan && `${plan.reps ?? '?'} reps${plan.gymKg != null ? ` à ${fmt(plan.gymKg)} kg` : ''}`}</span>
                )}
              </button>
              {saved?.completed && (
                <IconButton label={saved.comment ? 'Modifier la note' : 'Ajouter une note'} className={saved.comment ? 'text-link' : ''} onClick={() => setNoting(i)}>
                  <NoteIcon />
                </IconButton>
              )}
            </li>
          )
        })}
      </ol>
      {active === undefined && (
        <Button variant="ghost" className="self-start" onClick={() => setExtra(1)}><PlusIcon size={16} /> Série en plus</Button>
      )}
      {noting != null && (
        <NoteModal
          initial={setOf(noting)?.comment ?? ''} onClose={() => setNoting(null)}
          onSave={(text) => { onNote(noting, text || null); setNoting(null) }}
        />
      )}
    </div>
  )
}

const RPES = [6, 7, 7.5, 8, 8.5, 9, 9.5, 10]

function SetEditor({ number, plan, step, reps, kg, rpe, isEdit, onValidate }: {
  number: number
  plan: (PlannedSet & { gymKg: number | null }) | undefined
  step: number
  reps: number | null
  kg: number | null
  rpe: number | null
  isEdit: boolean
  onValidate: (reps: number | null, kg: number | null, rpe: number | null) => void
}) {
  const [repsText, setReps] = useState(reps == null ? '' : String(reps))
  const [kgText, setKg] = useState(fmt(kg))
  const [effort, setEffort] = useState(rpe)
  const r = parseNum(repsText)
  const k = parseNum(kgText)
  const valid = r != null && Number.isInteger(r) && r >= 0 && (kgText.trim() === '' || k != null)

  return (
    <form
      className="flex flex-col gap-4 rounded-lg border border-line bg-panel p-4"
      onSubmit={(e) => {
        e.preventDefault()
        if (valid) onValidate(r, k, effort)
      }}
    >
      <div className="flex items-baseline justify-between">
        <h3>Série {number}</h3>
        <p className="text-[15px] text-dim">
          {plan ? <>Objectif {plan.reps ?? '?'} reps{plan.gymKg != null && ` à ${fmt(plan.gymKg)} kg`}</> : 'Série en plus'}
          {plan?.intensity && `, ${plan.intensity.type.toUpperCase()} ${fmt(plan.intensity.value)}`}
        </p>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Stepper label="Reps" value={repsText} onChange={setReps} step={1} />
        <Stepper label="Kg" value={kgText} onChange={setKg} step={step} />
      </div>
      <fieldset>
        <legend className="mb-1.5 text-sm text-dim">RPE ressenti (8 = encore 2 reps en réserve)</legend>
        <div className="grid grid-cols-8 gap-1">
          {RPES.map((n) => (
            <button
              key={n} type="button" aria-pressed={effort === n} onClick={() => setEffort(effort === n ? null : n)}
              className={`h-11 rounded-sm text-[15px] ${effort === n ? 'bg-ink font-bold text-bg' : 'bg-raised hover:bg-line'}`}
            >
              {fmt(n)}
            </button>
          ))}
        </div>
      </fieldset>
      <Button type="submit" variant="primary" size="lg" disabled={!valid}>{isEdit ? 'Corriger la série' : 'Valider la série'}</Button>
    </form>
  )
}

function Stepper({ label, value, onChange, step }: { label: string; value: string; onChange: (v: string) => void; step: number }) {
  const shift = (dir: 1 | -1) => onChange(fmt(Math.max(0, (parseNum(value) ?? 0) + dir * step)))
  const button = 'grid h-13 flex-1 place-items-center rounded-md bg-raised hover:bg-line active:bg-line'
  return (
    <div className="flex flex-col gap-2">
      <label className="flex flex-col rounded-md bg-bg pt-2 text-center">
        <span className="text-sm text-dim">{label}</span>
        <input
          inputMode={step === 1 ? 'numeric' : 'decimal'} value={value} onChange={(e) => onChange(e.target.value)} onFocus={(e) => e.target.select()}
          className="wide w-full rounded-md bg-transparent pb-1 text-center text-5xl font-extrabold outline-none focus:text-link"
        />
      </label>
      <div className="flex gap-2">
        <button type="button" className={button} aria-label={`${label} : moins ${fmt(step)}`} onClick={() => shift(-1)}><MinusIcon /></button>
        <button type="button" className={button} aria-label={`${label} : plus ${fmt(step)}`} onClick={() => shift(1)}><PlusIcon /></button>
      </div>
    </div>
  )
}

function NoteModal({ initial, onSave, onClose }: { initial: string; onSave: (t: string) => void; onClose: () => void }) {
  const [text, setText] = useState(initial)
  return (
    <Modal title="Note sur la série" onClose={onClose} footer={<Button variant="primary" onClick={() => onSave(text.trim())}>Enregistrer</Button>}>
      <textarea className="field py-3" rows={4} autoFocus value={text} onChange={(e) => setText(e.target.value)} aria-label="Note" placeholder="Forme cassée, douleur à l'épaule, trop facile…" />
    </Modal>
  )
}

function GymPicker({ gyms, gym, onPick }: { gyms: Gym[]; gym: Gym | null; onPick: (id: string | null) => void }) {
  const [open, setOpen] = useState(false)
  if (!gyms.length) return null
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-label={`Salle : ${gym?.name ?? 'aucune'}. Changer`} className="flex h-10 max-w-36 items-center rounded-md bg-raised px-3 text-sm">
        <GymLabel gym={gym} />
      </button>
      {open && (
        <Modal title="Tu t'entraînes où ?" onClose={() => setOpen(false)}>
          {[...gyms, null].map((g) => (
            <button
              key={g?.id ?? 'none'} type="button"
              className={`flex min-h-13 w-full items-center rounded-md px-3 text-left hover:bg-raised ${g?.id === gym?.id ? 'bg-raised font-semibold' : ''}`}
              onClick={() => { onPick(g?.id ?? null); setOpen(false) }}
            >
              {g ? <GymLabel gym={g} /> : <span className="text-dim">Sans salle (charges du programme)</span>}
            </button>
          ))}
          <p className="mt-3 text-sm leading-relaxed text-dim">Les charges prévues sont converties avec tes équivalences. Les séries déjà validées gardent la charge que tu as saisie.</p>
        </Modal>
      )}
    </>
  )
}

function useNow() {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const tick = () => setNow(Date.now())
    const id = setInterval(tick, 500)
    document.addEventListener('visibilitychange', tick)
    return () => {
      clearInterval(id)
      document.removeEventListener('visibilitychange', tick)
    }
  }, [])
  return now
}

function Clock({ from }: { from: number }) {
  return <span className="text-sm text-dim">{fmtClock(Math.max(0, Math.floor((useNow() - from) / 1000)))}</span>
}

function Rest({ rest, onChange }: { rest: NonNullable<Timer['rest']>; onChange: (r: Timer['rest']) => void }) {
  const now = useNow()
  const elapsed = Math.max(0, Math.floor(((rest.pausedAt ?? now) - rest.from) / 1000))
  const left = rest.seconds - elapsed
  const over = left < 0
  const [sound, setSound] = useState(soundOn)
  const planned = useRef(false)
  const { from, seconds, pausedAt } = rest
  // Le signal est programme a l'avance, et refait si le repos change.
  useEffect(() => {
    const delay = (from + seconds * 1000 - Date.now()) / 1000
    if (!sound || pausedAt || delay <= 0) return
    const cancel = scheduleChime(delay)
    planned.current = cancel != null
    return () => {
      planned.current = false
      cancel?.()
    }
  }, [from, seconds, pausedAt, sound])
  useEffect(() => {
    if (!over) return
    navigator.vibrate?.([200, 100, 200])
    // Page rechargee pendant le repos : rien n'etait programme, on tente maintenant.
    if (soundOn() && !planned.current) scheduleChime(0)
  }, [over])

  return (
    <div className="flex items-center gap-2">
      <div className="flex-1">
        <button
          type="button" aria-pressed={sound} aria-label={sound ? 'Couper le son de fin de repos' : 'Activer le son de fin de repos'}
          className="-mt-2 flex items-center gap-1.5 pt-2 pb-0.5 text-[13px] text-dim hover:text-ink"
          onClick={() => {
            setSound(!sound)
            rememberSound(!sound)
          }}
        >
          {rest.pausedAt ? 'En pause' : over ? 'Dépassé' : 'Repos'} {sound ? <SoundIcon size={15} /> : <MuteIcon size={15} />}
        </button>
        <p className={`wide text-3xl leading-none font-extrabold ${over ? 'text-warn' : ''}`} role="timer">{fmtClock(left)}</p>
      </div>
      <Button onClick={() => onChange({ ...rest, seconds: rest.seconds + 30 })}>+30 s</Button>
      <Button
        onClick={() =>
          onChange(rest.pausedAt ? { ...rest, from: rest.from + (Date.now() - rest.pausedAt), pausedAt: null } : { ...rest, pausedAt: Date.now() })
        }
      >
        {rest.pausedAt ? 'Reprendre' : 'Pause'}
      </Button>
      <Button variant="ghost" onClick={() => onChange(null)}>Passer</Button>
    </div>
  )
}

function useWakeLock(on: boolean) {
  useEffect(() => {
    if (!on || !('wakeLock' in navigator)) return
    let lock: WakeLockSentinel | null = null
    let ended = false
    const request = () => {
      if (document.visibilityState !== 'visible') return
      navigator.wakeLock.request('screen').then((l) => {
        if (ended) void l.release()
        else lock = l
      }, () => {}) // refuse en economie d'energie : l'ecran s'eteindra, sans plus
    }
    request()
    document.addEventListener('visibilitychange', request)
    return () => {
      ended = true
      document.removeEventListener('visibilitychange', request)
      void lock?.release()
    }
  }, [on])
}

const RATINGS = [
  { key: 'intensity_rating', label: 'Intensité', low: 'trop facile', high: 'trop dur' },
  { key: 'duration_rating', label: 'Durée', low: 'trop courte', high: 'trop longue' },
  { key: 'relevance_rating', label: 'Choix des exos', low: 'pas adaptés', high: 'parfaits' },
] as const

function recordOf(exercise: Exercise | undefined, sets: SetLog[], variant: ExerciseVariant | null) {
  const top = sets.reduce<{ kg: number; reps: number } | null>((best, s) => {
    const kg = logRefWeight(s, variant)
    return kg != null && (s.actual_reps ?? 0) > 0 && (!best || kg > best.kg) ? { kg, reps: s.actual_reps! } : best
  }, null)
  return top && exercise && top.kg > (exercise.pr_weight ?? Infinity) ? { exercise, ...top } : null
}

function Summary({ steps, setOf, logId, gymId, lookup, title, programUrl }: {
  steps: Step[]
  setOf: (s: Step, i: number) => SetLog | undefined
  logId: string | null
  gymId: string | null
  lookup: Lookup
  title: string
  programUrl: string
}) {
  const log = logId ? lookup.logs.get(logId) : undefined
  const lines = steps.map((step) => {
    const done = Array.from({ length: 40 }, (_, i) => setOf(step, i)).filter((s) => s?.completed) as SetLog[]
    const planned = step.block.no_sets_mode ? 1 : step.sets.length
    const met = done.length >= planned && done.every((s) => (s.actual_reps ?? 0) >= (s.planned_reps ?? 0) && (s.actual_weight ?? 0) >= (s.planned_weight ?? 0))
    // Remplace en cours d'exercice : chaque exercice garde ses series.
    const parts = [...groupBy(done, lookup.exerciseOfSet)].map(([id, sets]) => {
      const exercise = lookup.exercises.get(id)
      const variant = lookup.variantOf(id, gymId)
      return { exercise, name: variant?.name || exercise?.name || 'Exercice', sets, record: recordOf(exercise, sets, variant) }
    })
    return { step, done, met, parts }
  })
  const records = lines.flatMap((l) => l.parts.flatMap((p) => (p.record ? [p.record] : [])))
  const metCount = lines.filter((l) => l.met).length

  return (
    <Page title="Séance terminée">
      <p className="-mt-3 text-dim">
        {title}{log?.duration_seconds != null && `, ${fmtDuration(log.duration_seconds)}`}. {metCount} exercice{metCount > 1 ? 's' : ''} sur {lines.length} à l'objectif.
      </p>
      <ul className="flex flex-col divide-y divide-line rounded-lg bg-panel px-4">
        {lines.map(({ step, done, met, parts }) => (
          <li key={step.block.id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-3">
            <span>{parts.length ? parts.map((p) => p.name).join(' puis ') : step.name}</span>
            <span className={met ? 'text-good' : 'text-warn'}>
              {!done.length ? 'Pas fait' : step.block.no_sets_mode ? 'Fait' : parts.map((p) => summarize(p.sets.map((s) => ({ reps: s.actual_reps, kg: s.actual_weight })))).join(' puis ')}
              {!met && !step.block.no_sets_mode && <span className="ml-2 text-sm text-dim">prévu {summarize(step.sets.map((s) => ({ reps: s.reps, kg: s.gymKg })))}</span>}
            </span>
          </li>
        ))}
      </ul>

      {records.map((r) => (
        <div key={r.exercise.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-panel p-4">
          <p><strong>Nouveau record</strong> sur {r.exercise.name} : {fmt(r.kg)} kg × {r.reps}{r.exercise.pr_weight != null && <span className="text-dim"> (avant : {fmt(r.exercise.pr_weight)} kg)</span>}</p>
          <Button onClick={() => updateExercise(r.exercise.id, { pr_weight: r.kg, pr_reps: r.reps })}>Enregistrer le record</Button>
        </div>
      ))}

      {log && (
        <section className="flex flex-col gap-5">
          <h2 className="text-lg">Ton ressenti (facultatif)</h2>
          {RATINGS.map(({ key, label, low, high }) => (
            <fieldset key={key}>
              <legend className="mb-2 text-[15px]">{label} <span className="text-dim">: de 1, {low}, à 10, {high}</span></legend>
              <div className="grid grid-cols-10 gap-1">
                {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
                  <button
                    key={n} type="button" aria-pressed={log[key] === n} onClick={() => updateLog(log.id, { [key]: n })}
                    className={`h-11 rounded-sm text-[15px] ${log[key] === n ? 'bg-ink font-bold text-bg' : 'bg-raised hover:bg-line'}`}
                  >
                    {n}
                  </button>
                ))}
              </div>
            </fieldset>
          ))}
        </section>
      )}
      <div className="flex flex-wrap gap-2">
        <Link to="/"><Button variant="primary">Retour à l'accueil</Button></Link>
        <Link to={programUrl}><Button>Voir la suite dans le tableur</Button></Link>
      </div>
    </Page>
  )
}

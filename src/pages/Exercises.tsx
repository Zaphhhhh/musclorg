import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ExercisePicker } from '../components/ExercisePicker'
import { MinusIcon, PlusIcon } from '../components/icons'
import { Button, Checkbox, Empty, GymLabel, IconButton, Input, Modal, NumberField, Page, Plate, Segmented, Select, ask } from '../components/ui'
import { fmt, norm, plural } from '../lib/format'
import { DEFAULT_WARMUP } from '../lib/warmup'
import { describeVariant, estimate1RM, GYM_COLORS, toGym } from '../lib/gyms'
import {
  createGym, deleteExercise, deleteGym, deleteVariant, saveVariant, updateExercise, updateGym,
} from '../store/actions'
import { optionsOf } from '../lib/options'
import { useGyms, useLookup, useTables, type Lookup } from '../store/hooks'
import { MUSCLE_GROUPS, muscleLabel, type Exercise, type Gym, type MuscleGroup } from '../types/exercise'

type View = 'exos' | 'salles'

export default function ExercisesPage() {
  const [params, setParams] = useSearchParams()
  const view: View = params.get('vue') === 'salles' ? 'salles' : 'exos'
  const [adding, setAdding] = useState(false)
  const [editing, setEditing] = useState<string | null>(null)
  const [gymForm, setGymForm] = useState<Gym | 'new' | null>(null)
  const { exercises } = useTables()
  const current = exercises.find((e) => e.id === editing)

  return (
    <Page
      title={view === 'exos' ? 'Exercices' : 'Salles'}
      actions={
        view === 'exos'
          ? <Button variant="primary" onClick={() => setAdding(true)}>Ajouter un exercice</Button>
          : <Button variant="primary" onClick={() => setGymForm('new')}>Ajouter une salle</Button>
      }
    >
      <div>
        <Segmented<View>
          label="Affichage" value={view} onChange={(v) => setParams(v === 'salles' ? { vue: v } : {}, { replace: true })}
          options={[{ value: 'exos', label: 'Exercices' }, { value: 'salles', label: 'Salles et équivalences' }]}
        />
      </div>
      {view === 'exos' ? <ExerciseList onEdit={setEditing} /> : <Gyms onEditGym={setGymForm} onAdd={() => setGymForm('new')} />}
      {adding && <ExercisePicker title="Ajouter un exercice" onClose={() => setAdding(false)} onPick={(e) => setEditing(e.id)} />}
      {current && <ExerciseForm key={current.id} exercise={current} onClose={() => setEditing(null)} />}
      {gymForm && <GymForm gym={gymForm === 'new' ? null : gymForm} onClose={() => setGymForm(null)} />}
    </Page>
  )
}

function ExerciseList({ onEdit }: { onEdit: (id: string) => void }) {
  const { exercises, exercise_variants } = useTables()
  const [query, setQuery] = useState('')
  const [group, setGroup] = useState('')
  const [sort, setSort] = useState('nom')

  const list = useMemo(() => {
    const q = norm(query)
    const filtered = exercises.filter(
      (e) => norm(e.name).includes(q) && (!group || e.primary_muscle_group === group || e.secondary_muscle_groups.includes(group as MuscleGroup))
    )
    return filtered.sort((a, b) =>
      sort === 'pr' ? (b.pr_weight ?? 0) - (a.pr_weight ?? 0)
        : sort === 'recent' ? b.created_at.localeCompare(a.created_at)
          : a.name.localeCompare(b.name)
    )
  }, [exercises, query, group, sort])

  if (!exercises.length) {
    return <Empty title="Aucun exercice"><p>Ils s'ajoutent ici, ou directement depuis le tableur.</p></Empty>
  }
  return (
    <>
      <div className="grid gap-2 sm:grid-cols-[1fr_12rem_12rem]">
        <input className="field" placeholder="Chercher" aria-label="Chercher un exercice" value={query} onChange={(e) => setQuery(e.target.value)} />
        <Select aria-label="Muscle" value={group} onChange={(e) => setGroup(e.target.value)} options={[{ value: '', label: 'Tous les muscles' }, ...MUSCLE_GROUPS.map((g) => ({ value: g, label: muscleLabel(g) }))]} />
        <Select aria-label="Trier par" value={sort} onChange={(e) => setSort(e.target.value)} options={[{ value: 'nom', label: 'Par nom' }, { value: 'pr', label: 'Par record' }, { value: 'recent', label: 'Plus récents' }]} />
      </div>
      <ul className="flex flex-col divide-y divide-line">
        {list.map((e) => {
          const n = exercise_variants.filter((v) => v.exercise_id === e.id).length
          return (
            <li key={e.id}>
              <button type="button" onClick={() => onEdit(e.id)} className="flex min-h-15 w-full items-center justify-between gap-4 py-2 text-left hover:text-link">
                <span className="min-w-0">
                  <span className="block truncate">{e.name}</span>
                  <span className="block text-sm text-dim">
                    {[muscleLabel(e.primary_muscle_group ?? ''), n ? plural(n, 'équivalence') : ''].filter(Boolean).join(', ') || 'Muscle à préciser'}
                  </span>
                </span>
                {e.pr_weight != null && <span className="shrink-0 font-semibold">{fmt(e.pr_weight)} kg{e.pr_reps ? ` × ${e.pr_reps}` : ''}</span>}
              </button>
            </li>
          )
        })}
        {!list.length && <li className="py-6 text-dim">Aucun exercice ne correspond.</li>}
      </ul>
    </>
  )
}

function ExerciseForm({ exercise, onClose }: { exercise: Exercise; onClose: () => void }) {
  const gyms = useGyms()
  const lookup = useLookup()
  const { session_blocks, set_logs } = useTables()
  const [draft, setDraft] = useState(exercise)
  const [variantGym, setVariantGym] = useState<Gym | null>(null)
  const patch = (p: Partial<Exercise>) => setDraft((d) => ({ ...d, ...p }))
  const used = session_blocks.some((b) => b.exercise_id === exercise.id || optionsOf(b).some((a) => a.exercise_id === exercise.id)) || set_logs.some((s) => s.exercise_id === exercise.id)

  const save = () => {
    const { id: _id, user_id: _u, created_at: _c, updated_at: _up, ...data } = draft
    updateExercise(exercise.id, { ...data, name: draft.name.trim() })
    onClose()
  }

  if (variantGym) return <VariantForm exercise={exercise} gym={variantGym} onClose={() => setVariantGym(null)} />
  return (
    <Modal
      title="Exercice"
      onClose={onClose}
      footer={
        <>
          <Button
            variant="danger" className="mr-auto" disabled={used} title={used ? 'Utilisé dans un programme ou une séance' : undefined}
            onClick={async () => {
              if (await ask({ title: `Supprimer ${exercise.name} ?`, body: 'Ses équivalences seront supprimées aussi.', action: 'Supprimer' })) {
                deleteExercise(exercise.id)
                onClose()
              }
            }}
          >
            Supprimer
          </Button>
          <Button variant="primary" disabled={!draft.name.trim()} onClick={save}>Enregistrer</Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Input label="Nom" value={draft.name} onChange={(e) => patch({ name: e.target.value })} />
        <Select
          label="Muscle principal" value={draft.primary_muscle_group ?? ''}
          onChange={(e) => {
            const g = (e.target.value || null) as MuscleGroup | null
            patch({ primary_muscle_group: g, secondary_muscle_groups: draft.secondary_muscle_groups.filter((x) => x !== g) })
          }}
          options={[{ value: '', label: 'À préciser' }, ...MUSCLE_GROUPS.map((g) => ({ value: g, label: muscleLabel(g) }))]}
        />
        <fieldset>
          <legend className="mb-2 text-sm text-dim">Muscles secondaires</legend>
          <div className="flex flex-wrap gap-1.5">
            {MUSCLE_GROUPS.filter((g) => g !== draft.primary_muscle_group).map((g) => {
              const on = draft.secondary_muscle_groups.includes(g)
              return (
                <button
                  key={g} type="button" aria-pressed={on}
                  onClick={() => patch({ secondary_muscle_groups: on ? draft.secondary_muscle_groups.filter((x) => x !== g) : [...draft.secondary_muscle_groups, g] })}
                  className={`h-9 rounded-md px-3 text-sm ${on ? 'bg-ink font-semibold text-bg' : 'bg-raised text-dim hover:text-ink'}`}
                >
                  {muscleLabel(g)}
                </button>
              )
            })}
          </div>
        </fieldset>
        <div className="grid grid-cols-2 gap-3">
          <NumberField label="Record" unit="kg" value={draft.pr_weight} onChange={(v) => patch({ pr_weight: v })} />
          <NumberField label="Reps du record" value={draft.pr_reps} onChange={(v) => patch({ pr_reps: v })} />
        </div>
        <section>
          <h3 className="mb-1 text-[15px]">Dans tes salles</h3>
          {gyms.length === 0 ? (
            <p className="text-sm text-dim">Ajoute tes salles dans l'onglet « Salles et équivalences ».</p>
          ) : (
            <ul className="divide-y divide-line">
              {gyms.map((g) => {
                const v = lookup.variantOf(exercise.id, g.id)
                return (
                  <li key={g.id}>
                    <button type="button" className="flex min-h-12 w-full items-center justify-between gap-3 text-left hover:text-link" onClick={() => setVariantGym(g)}>
                      <GymLabel gym={g} />
                      <span className="truncate text-sm text-dim">{v ? [v.name, describeVariant(v)].filter(Boolean).join(', ') : 'Mêmes charges'}</span>
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </section>
        <details>
          <summary className="cursor-pointer py-2 text-[15px]">Valeurs par défaut dans le tableur</summary>
          <div className="mt-2 grid grid-cols-2 gap-3">
            <NumberField label="Séries" value={draft.default_sets} onChange={(v) => patch({ default_sets: v })} />
            <NumberField label="Reps" value={draft.default_reps} onChange={(v) => patch({ default_reps: v })} />
            <NumberField label="Charge" unit="kg" value={draft.default_weight} onChange={(v) => patch({ default_weight: v })} />
            <NumberField label="Repos" unit="s" value={draft.default_rest_seconds} onChange={(v) => patch({ default_rest_seconds: v })} />
          </div>
        </details>
        <WarmupFields draft={draft} patch={patch} />
        <Checkbox
          label={<>Mon poids de corps compte dans la charge<span className="block text-[13px] text-dim">Tractions, dips… Note seulement le lest en séance, ou laisse vide.</span></>}
          checked={draft.uses_bodyweight ?? false} onChange={(v) => patch({ uses_bodyweight: v })}
        />
        <Checkbox label="Compte dans le volume par muscle" checked={draft.counts_in_volume} onChange={(v) => patch({ counts_in_volume: v })} />
      </div>
    </Modal>
  )
}

function WarmupFields({ draft, patch }: { draft: Exercise; patch: (p: Partial<Exercise>) => void }) {
  const steps = draft.warmup_config?.steps?.length ? draft.warmup_config.steps : DEFAULT_WARMUP
  const setSteps = (next: typeof steps) => patch({ warmup_config: { steps: next } })
  return (
    <div>
      <Checkbox label="Proposer des séries d'échauffement" checked={draft.warmup_enabled} onChange={(v) => patch({ warmup_enabled: v })} />
      {draft.warmup_enabled && (
        <div className="flex flex-col gap-2 rounded-md bg-raised p-3">
          {steps.map((s, i) => (
            <div key={i} className="flex items-end gap-2">
              <NumberField label="Charge" unit="%" value={s.pct} onChange={(v) => setSteps(steps.map((x, k) => (k === i ? { ...x, pct: v ?? 0 } : x)))} />
              <NumberField label="Reps" value={s.reps} onChange={(v) => setSteps(steps.map((x, k) => (k === i ? { ...x, reps: Math.round(v ?? 0) } : x)))} />
              <IconButton label={`Retirer le palier ${i + 1}`} disabled={steps.length === 1} onClick={() => setSteps(steps.filter((_, k) => k !== i))}><MinusIcon /></IconButton>
            </div>
          ))}
          <Button size="sm" variant="ghost" className="self-start" onClick={() => setSteps([...steps, { pct: 90, reps: 1 }])}><PlusIcon size={16} /> Palier</Button>
          <p className="text-[13px] text-dim">En % de la charge de travail du jour, arrondi au pas de la salle.</p>
        </div>
      )}
    </div>
  )
}

// Propose un ratio a partir des seances deja faites dans les deux contextes.
function suggestRatio(exercise: Exercise, gym: Gym, lookup: Lookup): { ratio: number; n: number } | null {
  const here: number[] = []
  const reference: number[] = []
  for (const log of lookup.logs.values()) {
    const list = log.gym_id === gym.id ? here : lookup.variantOf(exercise.id, log.gym_id) ? null : reference
    if (!list) continue
    const best = Math.max(
      0,
      ...(lookup.setsByLog.get(log.id) ?? [])
        .filter((s) => s.completed && s.actual_weight != null && lookup.exerciseOfSet(s) === exercise.id)
        .map((s) => estimate1RM(s.actual_weight!, s.actual_reps) ?? 0)
    )
    if (best > 0) list.push(best)
  }
  if (here.length < 2 || reference.length < 2) return null
  const median = (xs: number[]) => {
    const s = xs.sort((a, b) => a - b)
    const m = s.length >> 1
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
  }
  return { ratio: Math.round((median(here) / median(reference)) * 100) / 100, n: here.length }
}

function VariantForm({ exercise, gym, onClose }: { exercise: Exercise; gym: Gym; onClose: () => void }) {
  const lookup = useLookup()
  const saved = lookup.variantOf(exercise.id, gym.id)
  const [name, setName] = useState(saved?.name ?? '')
  // L'equivalence se saisit avec un couple de charges, plus parlant qu'un ratio.
  const base = exercise.pr_weight ?? 100
  const [program, setProgram] = useState<number | null>(base)
  const [here, setHere] = useState<number | null>(saved ? Math.round((base * saved.ratio + saved.offset_kg) * 100) / 100 : base)
  const [offset, setOffset] = useState<number | null>(saved?.offset_kg ?? 0)
  const [increment, setIncrement] = useState<number | null>(saved?.increment ?? 2.5)
  const suggestion = saved ? null : suggestRatio(exercise, gym, lookup)

  const ratio = program && here != null ? (here - (offset ?? 0)) / program : 0
  const valid = ratio > 0 && (increment == null || increment > 0)
  const variant = { ratio, offset_kg: offset ?? 0, increment }

  return (
    <Modal
      title={<span className="flex items-center gap-2"><Plate color={gym.color} /> {exercise.name}</span>}
      onClose={onClose}
      footer={
        <>
          {saved && <Button variant="danger" className="mr-auto" onClick={() => { deleteVariant(saved.id); onClose() }}>Remettre les mêmes charges</Button>}
          <Button
            variant="primary" disabled={!valid}
            onClick={() => {
              saveVariant(exercise.id, gym.id, { name: name.trim() || null, ...variant, ratio: Math.round(ratio * 10000) / 10000 })
              onClose()
            }}
          >
            Enregistrer
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Input
          label={`Ce que tu fais à ${gym.name}`} value={name} onChange={(e) => setName(e.target.value)} placeholder={exercise.name}
          hint="Machine ou variante différente. Laisse vide si c'est le même exercice."
        />
        <div className="grid grid-cols-2 gap-3">
          <NumberField label="Au programme" unit="kg" value={program} onChange={setProgram} />
          <NumberField label={`À ${gym.name}`} unit="kg" value={here} onChange={setHere} />
        </div>
        {suggestion && program && (
          <Button size="sm" className="self-start" onClick={() => { setOffset(0); setHere(Math.round(program * suggestion.ratio * 2) / 2) }}>
            D'après tes {suggestion.n} séances ici : × {fmt(suggestion.ratio)}
          </Button>
        )}
        <div className="grid grid-cols-2 gap-3">
          <NumberField label="Pas de charge" unit="kg" value={increment} onChange={setIncrement} hint="Écart entre deux crans." />
          <NumberField label="Décalage fixe" unit="kg" value={offset} onChange={setOffset} hint="Par exemple une barre plus lourde. 0 en général." />
        </div>
        {valid ? (
          <ul className="flex flex-wrap gap-x-6 gap-y-1 rounded-md bg-raised p-3 text-[15px]">
            {[0.6, 0.8, 1].map((f) => Math.round(((program ?? 0) * f) / 2.5) * 2.5).map((kg) => (
              <li key={kg}>{fmt(kg)} → <strong>{fmt(toGym(kg, variant))} kg</strong></li>
            ))}
          </ul>
        ) : (
          <p className="text-bad">Ces charges ne donnent pas une équivalence valable.</p>
        )}
      </div>
    </Modal>
  )
}

function Gyms({ onEditGym, onAdd }: { onEditGym: (g: Gym) => void; onAdd: () => void }) {
  const gyms = useGyms()
  const lookup = useLookup()
  const { exercises, session_blocks } = useTables()
  const [editing, setEditing] = useState<{ exercise: Exercise; gym: Gym } | null>(null)
  const rows = useMemo(() => {
    const used = new Set(session_blocks.flatMap((b) => [b.exercise_id, ...optionsOf(b).map((a) => a.exercise_id)]))
    return exercises
      .filter((e) => used.has(e.id) && e.primary_muscle_group !== 'Cardio')
      .sort((a, b) => a.name.localeCompare(b.name))
  }, [exercises, session_blocks])

  if (!gyms.length) {
    return (
      <Empty title="Tu t'entraînes à plusieurs endroits ?">
        <p>Ajoute tes salles, puis indique pour chaque exercice ce que 100 kg de ton programme valent là-bas. Les séances et les graphiques feront la conversion.</p>
        <Button variant="primary" onClick={onAdd}>Ajouter une salle</Button>
      </Empty>
    )
  }
  return (
    <>
      <ul className="flex flex-wrap gap-2">
        {gyms.map((g) => (
          <li key={g.id}><Button onClick={() => onEditGym(g)}><GymLabel gym={g} /></Button></li>
        ))}
      </ul>
      {rows.length === 0 ? (
        <p className="text-dim">Les exercices de tes programmes apparaîtront ici pour régler leurs équivalences.</p>
      ) : (
        <div className="-mx-4 overflow-x-auto px-4 md:mx-0 md:px-0">
          <table className="w-full border-collapse text-[15px]">
            <caption className="pb-3 text-left text-sm text-dim">Touche une case pour dire ce que tu fais dans cette salle et à quelle charge.</caption>
            <thead>
              <tr className="border-b border-line text-left text-sm text-dim">
                <th className="py-2 pr-4 font-normal">Au programme</th>
                {gyms.map((g) => <th key={g.id} className="min-w-40 px-2 py-2 font-normal text-ink"><GymLabel gym={g} /></th>)}
              </tr>
            </thead>
            <tbody>
              {rows.map((e) => (
                <tr key={e.id} className="border-b border-line">
                  <th scope="row" className="min-w-36 py-2 pr-4 text-left font-normal">{e.name}</th>
                  {gyms.map((g) => {
                    const v = lookup.variantOf(e.id, g.id)
                    return (
                      <td key={g.id} className="p-1">
                        <button type="button" onClick={() => setEditing({ exercise: e, gym: g })} className="min-h-12 w-full rounded-md px-2 py-1.5 text-left hover:bg-raised">
                          {v ? (
                            <>
                              <span className="block font-semibold">{describeVariant(v)}</span>
                              <span className="block text-[13px] text-dim">{[v.name, v.increment && `par ${fmt(v.increment)} kg`].filter(Boolean).join(', ')}</span>
                            </>
                          ) : <span className="text-dim">Mêmes charges</span>}
                        </button>
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {editing && <VariantForm {...editing} onClose={() => setEditing(null)} />}
    </>
  )
}

function GymForm({ gym, onClose }: { gym: Gym | null; onClose: () => void }) {
  const [name, setName] = useState(gym?.name ?? '')
  const [color, setColor] = useState(gym?.color ?? null)
  const save = () => {
    if (gym) updateGym(gym.id, { name: name.trim(), color: color ?? gym.color })
    else createGym(name.trim())
    onClose()
  }
  return (
    <Modal
      title={gym ? 'Modifier la salle' : 'Nouvelle salle'}
      onClose={onClose}
      footer={
        <>
          {gym && (
            <Button
              variant="danger" className="mr-auto"
              onClick={async () => {
                if (await ask({ title: `Supprimer ${gym.name} ?`, body: "Tes séances restent dans l'historique, mais sans salle ni conversion. C'est définitif.", action: 'Supprimer la salle' })) {
                  deleteGym(gym.id)
                  onClose()
                }
              }}
            >
              Supprimer
            </Button>
          )}
          <Button variant="primary" disabled={!name.trim()} onClick={save}>{gym ? 'Enregistrer' : 'Ajouter'}</Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Input label="Nom" autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Basic-Fit centre, maison…" />
        {gym && (
          <fieldset>
            <legend className="mb-2 text-sm text-dim">Couleur</legend>
            <div className="flex gap-2">
              {GYM_COLORS.map((c, i) => (
                <button key={c} type="button" aria-label={`Couleur ${i + 1}`} aria-pressed={color === c} onClick={() => setColor(c)} className={`grid size-12 place-items-center rounded-md ${color === c ? 'bg-raised ring-2 ring-ink' : ''}`}>
                  <Plate color={c} size={28} />
                </button>
              ))}
            </div>
          </fieldset>
        )}
      </div>
    </Modal>
  )
}


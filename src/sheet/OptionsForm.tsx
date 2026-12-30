import { useState } from 'react'
import { CheckIcon, PlusIcon } from '../components/icons'
import { ExercisePicker } from '../components/ExercisePicker'
import { Button, GymLabel, Modal, NumberField } from '../components/ui'
import { MAX_OPTIONS, optionsOf, toggleGym } from '../lib/options'
import { updateRow } from '../store/actions'
import { useGyms, useLookup } from '../store/hooks'
import type { SheetRow } from './model'

// Les exercices qui peuvent prendre la place du principal, et dans quelles salles.
export function OptionsForm({ row, onClose }: { row: SheetRow; onClose: () => void }) {
  const lookup = useLookup()
  const gyms = useGyms()
  const last = row.cells.findLast((c) => c != null)!
  const [list, setList] = useState(() => optionsOf(last))
  const [adding, setAdding] = useState(false)
  const nameOf = (id: string) => lookup.exercises.get(id)?.name ?? 'Exercice'

  if (adding) {
    return (
      <ExercisePicker
        title={`Option pour ${nameOf(last.exercise_id)}`} near={lookup.exercises.get(last.exercise_id)?.primary_muscle_group}
        exclude={[last.exercise_id, ...list.map((a) => a.exercise_id)]} onClose={() => setAdding(false)}
        onPick={(e) => setList((l) => [...l, { exercise_id: e.id, gym_ids: [], step_kg: 2.5 }])}
      />
    )
  }
  return (
    <Modal
      title="Options d'exercice" onClose={onClose}
      footer={<Button variant="primary" onClick={() => { updateRow(row, { alternatives: list }); onClose() }}>Enregistrer</Button>}
    >
      <p className="text-[15px] text-dim">
        Exercice principal : <span className="text-ink">{nameOf(last.exercise_id)}</span>. En séance, tu passes d'une option à l'autre d'un appui.
      </p>
      <ul className="mt-3 flex flex-col divide-y divide-line border-y border-line empty:hidden">
        {list.map((a) => (
          <li key={a.exercise_id} className="flex flex-col gap-2 py-3">
            <div className="flex items-center justify-between gap-3">
              <span className="min-w-0 font-semibold">{nameOf(a.exercise_id)}</span>
              <button type="button" className="shrink-0 py-1 text-sm text-dim underline hover:text-ink" aria-label={`Retirer ${nameOf(a.exercise_id)}`} onClick={() => setList(list.filter((x) => x !== a))}>Retirer</button>
            </div>
            {gyms.length > 0 && (
              <div role="group" aria-label={`Salles où faire ${nameOf(a.exercise_id)}`} className="flex flex-wrap items-center gap-2">
                <span className="text-sm text-dim">D'office à</span>
                {gyms.map((g) => {
                  const on = a.gym_ids.includes(g.id)
                  return (
                    <button
                      key={g.id} type="button" aria-pressed={on} onClick={() => setList(toggleGym(list, a.exercise_id, g.id))}
                      className={`inline-flex h-10 max-w-full items-center gap-2 rounded-md px-3 text-sm ${on ? 'bg-raised font-semibold' : 'border border-line text-dim'}`}
                    >
                      <GymLabel gym={g} />{on && <CheckIcon size={16} />}
                    </button>
                  )
                })}
              </div>
            )}
            <NumberField
              label="Ajouter après chaque séance réussie" unit="kg" value={a.step_kg}
              onChange={(kg) => setList(list.map((x) => (x === a ? { ...a, step_kg: kg == null ? null : Math.max(0, kg) } : x)))}
            />
          </li>
        ))}
      </ul>
      {list.length < MAX_OPTIONS && <Button className="mt-4" onClick={() => setAdding(true)}><PlusIcon size={16} /> Ajouter une option</Button>}
      <p className="mt-4 text-[13px] leading-relaxed text-dim">
        {MAX_OPTIONS} options au plus, pour toutes les semaines du cycle. Les séries et les reps prévues restent les mêmes. Une séance est réussie quand toutes les séries atteignent leurs reps, sinon la charge ne bouge pas. En décharge, elle descend à 80 %. Laisse vide pour gérer la charge toi-même.
      </p>
    </Modal>
  )
}

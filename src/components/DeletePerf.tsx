import { useState } from 'react'
import { fmt, fmtDate, plural } from '../lib/format'
import { deleteSets } from '../store/actions'
import { useLookup } from '../store/hooks'
import type { SetLog } from '../types/workoutLog'
import { Button, Checkbox, Modal } from './ui'

export interface Perf { name: string; date: string; sets: SetLog[] }

const describe = (s: SetLog) =>
  s.actual_reps == null && s.actual_weight == null
    ? 'faite'
    : [s.actual_reps != null && `${s.actual_reps} reps`, s.actual_weight != null && `${fmt(s.actual_weight)} kg`].filter(Boolean).join(' à ')

// Tout est coche au depart : effacer la perf entiere est le cas courant, et on
// decoche pour ne retirer qu'une serie ratee a la saisie.
export function DeletePerf({ perf, onClose }: { perf: Perf; onClose: () => void }) {
  const { setsByLog } = useLookup()
  const [picked, setPicked] = useState(() => new Set(perf.sets.map((s) => s.id)))
  const logIds = new Set(perf.sets.map((s) => s.workout_log_id))
  const emptied = picked.size > 0 && [...logIds].every((id) => !setsByLog.get(id)?.some((s) => s.completed && !picked.has(s.id)))
  const toggle = (id: string, on: boolean) => {
    const next = new Set(picked)
    if (on) next.add(id)
    else next.delete(id)
    setPicked(next)
  }
  return (
    <Modal
      title={`Supprimer ${perf.name} ?`}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Annuler</Button>
          <Button
            variant="primary" disabled={!picked.size}
            onClick={() => {
              deleteSets([...picked])
              onClose()
            }}
          >
            {picked.size ? `Supprimer ${plural(picked.size, 'série')}` : 'Supprimer'}
          </Button>
        </>
      }
    >
      <p className="text-[15px] text-dim">Séance du {fmtDate(perf.date, { day: 'numeric', month: 'long', year: 'numeric' })}. Décoche les séries à garder.</p>
      <div className="my-2 flex flex-col">
        {perf.sets.map((s) => (
          <Checkbox key={s.id} label={`Série ${s.set_index + 1} : ${describe(s)}`} checked={picked.has(s.id)} onChange={(on) => toggle(s.id, on)} />
        ))}
      </div>
      <p className="text-sm text-dim">
        {emptied && 'Il ne restera rien dans cette séance : elle sera supprimée aussi, avec sa durée et ses notes. '}
        C'est définitif.
      </p>
    </Modal>
  )
}

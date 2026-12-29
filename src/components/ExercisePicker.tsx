import { useMemo, useState } from 'react'
import { COMMON_EXERCISES } from '../lib/commonExercises'
import { norm } from '../lib/format'
import { createExercise } from '../store/actions'
import { useTables } from '../store/hooks'
import { muscleLabel, type Exercise } from '../types/exercise'
import { Modal } from './ui'

export function ExercisePicker({ title, onPick, onClose }: { title: string; onPick: (e: Exercise) => void; onClose: () => void }) {
  const { exercises } = useTables()
  const [query, setQuery] = useState('')

  const { mine, common, exact } = useMemo(() => {
    const words = norm(query).split(/\s+/).filter(Boolean)
    const match = (name: string, group: string | null) => {
      const text = norm(`${name} ${group ?? ''}`)
      return words.every((w) => text.includes(w))
    }
    const owned = new Set(exercises.map((e) => norm(e.name)))
    return {
      mine: exercises.filter((e) => match(e.name, e.primary_muscle_group)).sort((a, b) => a.name.localeCompare(b.name)),
      common: COMMON_EXERCISES.filter((e) => !owned.has(norm(e.name)) && match(e.name, e.primary_muscle_group)),
      exact: owned.has(norm(query.trim())),
    }
  }, [exercises, query])

  const pick = (e: Exercise) => {
    onPick(e)
    onClose()
  }
  const item = 'flex min-h-12 w-full items-center justify-between gap-3 rounded-md px-3 text-left hover:bg-raised'

  return (
    <Modal title={title} onClose={onClose}>
      <input
        className="field sticky top-0 z-10"
        placeholder="Chercher un exercice ou un muscle"
        aria-label="Chercher un exercice ou un muscle"
        autoFocus
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      <div className="mt-3 flex min-h-64 flex-col">
        {query.trim() && !exact && (
          <button type="button" className={`${item} text-link`} onClick={() => pick(createExercise(query.trim(), null))}>
            Créer « {query.trim()} »
          </button>
        )}
        {mine.length > 0 && <h3 className="px-3 pt-3 pb-1 text-sm font-normal text-dim">Mes exercices</h3>}
        {mine.map((e) => (
          <button key={e.id} type="button" className={item} onClick={() => pick(e)}>
            <span>{e.name}</span>
            <span className="text-sm text-dim">{muscleLabel(e.primary_muscle_group ?? '')}</span>
          </button>
        ))}
        {common.length > 0 && <h3 className="px-3 pt-3 pb-1 text-sm font-normal text-dim">Catalogue</h3>}
        {common.map((e) => (
          <button key={e.name} type="button" className={item} onClick={() => pick(createExercise(e.name, e.primary_muscle_group))}>
            <span>{e.name}</span>
            <span className="text-sm text-dim">{muscleLabel(e.primary_muscle_group)}</span>
          </button>
        ))}
      </div>
    </Modal>
  )
}

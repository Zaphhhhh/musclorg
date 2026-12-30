import { useMemo, useState } from 'react'
import { COMMON_EXERCISES } from '../lib/commonExercises'
import { norm } from '../lib/format'
import { createExercise } from '../store/actions'
import { useTables } from '../store/hooks'
import { muscleLabel, type Exercise, type MuscleGroup } from '../types/exercise'
import { Modal } from './ui'

// `near` : muscle a proposer en premier, quand on cherche un remplacant.
export function ExercisePicker({ title, near, exclude, onPick, onClose }: {
  title: string; near?: MuscleGroup | null; exclude?: string | string[]; onPick: (e: Exercise) => void; onClose: () => void
}) {
  const { exercises } = useTables()
  const [query, setQuery] = useState('')

  const { groups, exact } = useMemo(() => {
    const words = norm(query).split(/\s+/).filter(Boolean)
    const match = (name: string, group: string | null) => {
      const text = norm(`${name} ${group ?? ''}`)
      return words.every((w) => text.includes(w))
    }
    const skip = new Set([exclude ?? []].flat())
    const owned = new Set(exercises.map((e) => norm(e.name)))
    const mine = exercises.filter((e) => !skip.has(e.id) && match(e.name, e.primary_muscle_group)).sort((a, b) => a.name.localeCompare(b.name))
    const common = COMMON_EXERCISES.filter((e) => !owned.has(norm(e.name)) && match(e.name, e.primary_muscle_group))
    const same = (e: { primary_muscle_group: string | null }) => near != null && e.primary_muscle_group === near
    return {
      groups: [
        { title: 'Même muscle', mine: mine.filter(same), common: common.filter(same) },
        { title: 'Mes exercices', mine: mine.filter((e) => !same(e)), common: [] },
        { title: 'Catalogue', mine: [], common: common.filter((e) => !same(e)) },
      ].filter((g) => g.mine.length || g.common.length),
      exact: owned.has(norm(query.trim())),
    }
  }, [exercises, query, near, exclude])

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
        {groups.map((g) => (
          <section key={g.title}>
            <h3 className="px-3 pt-3 pb-1 text-sm font-normal text-dim">{g.title}</h3>
            {[...g.mine, ...g.common].map((e) => (
              <button
                key={'id' in e ? e.id : e.name} type="button" className={item}
                onClick={() => pick('id' in e ? e : createExercise(e.name, e.primary_muscle_group, { uses_bodyweight: /^(traction|dips)/i.test(e.name) }))}
              >
                <span>{e.name}</span>
                <span className="text-sm text-dim">{muscleLabel(e.primary_muscle_group ?? '')}</span>
              </button>
            ))}
          </section>
        ))}
      </div>
    </Modal>
  )
}

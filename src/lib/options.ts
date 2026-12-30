import type { Alternative, SessionBlock } from '../types/program'

type Block = Pick<SessionBlock, 'exercise_id'> & { alternatives?: Alternative[] | null }

export const MAX_OPTIONS = 3 // en plus de l'exercice principal

// Les options d'une ligne, sans l'exercice principal (il a pu le devenir depuis).
// `alternatives` manque dans un cache enregistre par une version precedente.
export const optionsOf = (block: Block): Alternative[] =>
  (block.alternatives ?? []).filter((a) => a.exercise_id !== block.exercise_id)

// L'exercice a faire dans cette salle.
export const exerciseIn = (block: Block, gymId: string | null | undefined): string =>
  (gymId && optionsOf(block).find((a) => a.gym_ids.includes(gymId))?.exercise_id) || block.exercise_id

// Une salle n'a qu'une option d'office : la donner a l'une la retire aux autres.
export const toggleGym = (list: Alternative[], exerciseId: string, gymId: string): Alternative[] =>
  list.map((a) => {
    const others = a.gym_ids.filter((g) => g !== gymId)
    return { ...a, gym_ids: a.exercise_id === exerciseId && others.length === a.gym_ids.length ? [...others, gymId] : others }
  })

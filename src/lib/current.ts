import type { PhaseWithWeeks, ProgramWithTree, SessionWithBlocks, WeekWithSessions } from '../types/program'
import type { Lookup } from '../store/hooks'

// "Ou j'en suis" : programme actif, prochaine seance, derniere salle.

const ACTIVE = 'musclorg_selected_program_id' // meme cle que la v1
const GYM = 'musclorg:salle'

export const setActiveProgram = (id: string) => localStorage.setItem(ACTIVE, id)
export const getActiveProgram = (programs: ProgramWithTree[]) =>
  programs.find((p) => p.id === localStorage.getItem(ACTIVE)) ?? programs[0]

export const rememberGym = (id: string | null) => localStorage.setItem(GYM, id ?? '')
export const lastGym = () => localStorage.getItem(GYM) || null

export interface Place {
  phase: PhaseWithWeeks
  week: WeekWithSessions
  weekIndex: number
  session: SessionWithBlocks
}

export const isDone = (session: { id: string }, lookup: Lookup) =>
  (lookup.logsBySession.get(session.id) ?? []).some((l) => lookup.setsByLog.get(l.id)?.some((s) => s.completed))

export function allPlaces(program: ProgramWithTree): Place[] {
  return program.phases.flatMap((phase) =>
    phase.weeks.flatMap((week, weekIndex) =>
      [...week.sessions]
        .sort((a, b) => a.order_index - b.order_index)
        .map((session) => ({ phase, week, weekIndex, session }))
    )
  )
}

// Premiere seance non faite apres la derniere realisee. S'il en reste une
// sautee dans la meme semaine, on la propose avant de changer de semaine.
export function nextPlace(program: ProgramWithTree, lookup: Lookup): { next: Place | null; last: Place | null } {
  const places = allPlaces(program)
  let last = -1
  let lastDate = ''
  places.forEach((p, i) => {
    const date = lookup.logsBySession.get(p.session.id)?.[0]?.performed_on
    if (date && date >= lastDate && isDone(p.session, lookup)) {
      last = i
      lastDate = date
    }
  })
  const open = (p: Place) => !isDone(p.session, lookup) && p.session.session_blocks.length > 0
  const lastPlace = places[last] ?? null
  const next =
    places.slice(last + 1).find((p) => open(p) && p.week.id === lastPlace?.week.id) ??
    places.find((p) => open(p) && p.week.id === lastPlace?.week.id) ??
    places.slice(last + 1).find(open) ??
    null
  return { next, last: lastPlace }
}

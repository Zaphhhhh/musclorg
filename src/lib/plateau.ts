import { fromISO } from './format'
import { mondayOf, type Outing } from './history'

export interface Plateau {
  best: Outing // la meilleure seance, qui n'a pas ete battue depuis
  last: Outing
}

const RECENT = 21 * 864e5

// Trois semaines d'entrainement de suite sans battre celle d'avant. Les
// decharges ne comptent pas, ni un cycle reparti plus bas qui remonte.
export function plateauOf(outings: Outing[], isDeload: (sessionId: string) => boolean, today: string): Plateau | null {
  const kept = outings.filter((o) => o.score != null && !isDeload(o.sessionId))
  const last = kept[kept.length - 1]
  if (!last || fromISO(today).getTime() - fromISO(last.date).getTime() > RECENT) return null
  const weeks = new Map<string, Outing>()
  for (const o of kept) {
    const key = mondayOf(o.date)
    const known = weeks.get(key)
    if (!known || o.score! > known.score!) weeks.set(key, o)
  }
  const recent = [...weeks.values()].slice(-4)
  if (recent.length < 4) return null
  const [before, first, , latest] = recent
  const beats = (a: Outing, b: Outing) => a.score! > b.score! * 1.005
  if (recent.slice(1).some((o) => beats(o, before)) || beats(latest, first)) return null
  return { best: before, last }
}

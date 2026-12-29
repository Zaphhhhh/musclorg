import { fmt } from '../lib/format'

interface Set { reps: number | null; kg: number | null }

const same = <T,>(xs: T[]) => xs.every((x) => x === xs[0])
export const joinReps = (sets: Set[]) => sets.map((s) => s.reps ?? '?').join('/')

// Le plus court possible, pour une case du tableur
export const shortReps = (sets: Set[]) =>
  sets.length > 1 && same(sets.map((s) => s.reps)) ? `${sets.length}×${sets[0].reps ?? '?'}` : joinReps(sets)

// 3×8 à 80 kg, 8/8/6 à 80 kg, ou 100/90 kg si les charges changent
export function summarize(sets: Set[], unit = true): string {
  if (!sets.length) return ''
  const reps = same(sets.map((s) => s.reps)) ? `${sets.length} × ${sets[0].reps ?? '?'}` : joinReps(sets)
  const kgs = sets.map((s) => s.kg)
  if (kgs.every((k) => k == null)) return reps
  const kg = same(kgs) ? fmt(kgs[0]) : kgs.map((k) => fmt(k) || '?').join('/')
  return `${reps} à ${kg}${unit ? ' kg' : ''}`
}

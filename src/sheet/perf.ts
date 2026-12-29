import { fmt, parseNum } from '../lib/format'

// Saisie rapide d'une perf deja faite : "8/8/6" et "80", "3x8" et "80/75/75".

export interface DoneSet { reps: number; kg: number | null }

// Un seul nombre de reps vaut pour toutes les series prevues. null = pas fait.
export function parsePerf(repsText: string, kgText: string, plannedSets: number): DoneSet[] | null {
  const raw = repsText.trim()
  if (!raw) {
    if (kgText.trim()) throw new Error('Il manque les reps.')
    return null
  }
  const times = /^(\d+)\s*[x×*]\s*(\d+)$/i.exec(raw)
  const parts = times ? Array<string>(Math.min(31, Number(times[1]))).fill(times[2]) : raw.split(/[\s/,;-]+/).filter(Boolean)
  if (!parts.length || parts.some((p) => !/^\d{1,3}$/.test(p))) throw new Error('Écris les reps comme 8/8/6 ou 3x8.')
  const reps = parts.map(Number)
  const list = !times && reps.length === 1 ? Array<number>(Math.max(1, plannedSets)).fill(reps[0]) : reps
  if (list.length > 30) throw new Error('30 séries au maximum.')

  const loads = kgText.trim().replace(/\s*kg$/i, '').split(/[\s/;]+/).filter(Boolean).map(parseNum)
  if (loads.some((k) => k == null || k < 0)) throw new Error('Écris la charge comme 80 ou 80/75/75.')
  if (loads.length > 1 && loads.length !== list.length) throw new Error(`${loads.length} charges pour ${list.length} série${list.length > 1 ? 's' : ''}.`)
  return list.map((r, i) => ({ reps: r, kg: loads.length > 1 ? loads[i] : (loads[0] ?? null) }))
}

// L'inverse, pour relire ce qui est deja enregistre.
export function perfText(sets: { reps: number | null; kg: number | null }[]): { reps: string; kg: string } {
  const kgs = sets.map((s) => s.kg)
  const reps = sets.map((s) => s.reps ?? 0)
  return {
    reps: reps.length === 1 ? `1x${reps[0]}` : reps.join('/'),
    kg: kgs.every((k) => k === kgs[0]) ? fmt(kgs[0]) : kgs.map((k) => fmt(k ?? 0)).join('/'),
  }
}

// Date la plus probable d'une seance oubliee : le meme jour que la semaine
// voisine deja faite, decale d'autant de semaines.
export function guessDate(dates: (string | null)[], week: number, today: string): string {
  for (let gap = 1; gap < dates.length; gap++) {
    for (const w of [week - gap, week + gap]) {
      const known = dates[w]
      if (!known) continue
      const d = new Date(`${known}T00:00:00Z`)
      d.setUTCDate(d.getUTCDate() + (week - w) * 7)
      const guess = d.toISOString().slice(0, 10)
      return guess > today ? today : guess
    }
  }
  return today
}

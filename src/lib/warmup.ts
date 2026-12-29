import type { WarmupConfig, WarmupStep } from '../types/exercise'
import { round } from './format'

export const DEFAULT_WARMUP: WarmupStep[] = [{ pct: 40, reps: 8 }, { pct: 60, reps: 5 }, { pct: 80, reps: 3 }]

// Series de montee vers la charge de travail, arrondies au pas de la salle.
export function warmupSets(config: WarmupConfig | null, topKg: number | null, increment: number): { reps: number; kg: number }[] {
  if (!topKg) return []
  const steps = config?.steps?.length ? config.steps : DEFAULT_WARMUP
  const out: { reps: number; kg: number }[] = []
  for (const s of steps) {
    const kg = round((topKg * s.pct) / 100, increment)
    // Charge legere : deux paliers arrondis au meme cran n'en font qu'un.
    if (kg > (out[out.length - 1]?.kg ?? 0) && kg < topKg) out.push({ reps: s.reps, kg })
  }
  return out
}

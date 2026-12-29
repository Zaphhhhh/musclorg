import { useMemo } from 'react'
import type { PhaseWithWeeks } from '../types/program'
import { useLookup } from '../store/hooks'
import { createEvaluator } from './evaluate'
import { buildSheet } from './model'

export function useSheet(phase: PhaseWithWeeks | undefined) {
  const lookup = useLookup()
  const sheet = useMemo(() => (phase ? buildSheet(phase) : null), [phase])
  const evaluator = useMemo(
    () =>
      sheet &&
      createEvaluator(
        sheet,
        (id) => lookup.actuals.get(id) ?? null,
        (id) => lookup.exercises.get(id)?.pr_weight ?? null
      ),
    [sheet, lookup]
  )
  return { sheet, evaluator, lookup }
}

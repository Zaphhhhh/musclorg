import { useMemo, useSyncExternalStore } from 'react'
import { selectLookup, selectPrograms } from './select'
import { getState, subscribe } from './store'

export { groupBy, type Lookup } from './select'

export const useStore = () => useSyncExternalStore(subscribe, getState)
export const useTables = () => useStore().tables

export const usePrograms = () => selectPrograms(useTables())
export const useLookup = () => selectLookup(useTables())
export const useGyms = () => {
  const { gyms } = useTables()
  return useMemo(() => [...gyms].sort((a, b) => a.order_index - b.order_index), [gyms])
}

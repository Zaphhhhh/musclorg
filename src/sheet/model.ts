import type { PhaseWithWeeks, Session, SessionBlock, SessionWithBlocks, WeekWithSessions } from '../types/program'

// Le tableur d'un cycle : une colonne par semaine, une ligne par exercice,
// regroupees par seance. Construit a partir de l'arbre semaine > seance > bloc.

export interface SheetRow {
  key: string
  slotKey: string
  line: number // numero affiche (L1, L2...)
  exerciseId: string
  cells: (SessionBlock | null)[]
}

export interface SheetSlot {
  key: string
  name: string
  dayOfWeek: number | null
  sessions: (Session | null)[]
  rows: SheetRow[]
}

export interface Sheet {
  phase: PhaseWithWeeks
  weeks: WeekWithSessions[]
  slots: SheetSlot[]
  rows: SheetRow[]
}

// Fusionne l'ordre de chaque semaine : une cle nouvelle se place juste apres
// celle qui la precede dans sa semaine.
function mergeOrder(lists: string[][]): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  for (const list of lists) {
    let at = 0
    for (const key of list) {
      if (seen.has(key)) {
        at = out.indexOf(key) + 1
      } else {
        out.splice(at++, 0, key)
        seen.add(key)
      }
    }
  }
  return out
}

const byOrder = (a: { order_index: number; id: string }, b: { order_index: number; id: string }) =>
  a.order_index - b.order_index || a.id.localeCompare(b.id)

// Une cle en double dans la meme semaine donnerait deux blocs pour une seule
// cellule : le deuxieme recoit sa propre ligne au lieu de disparaitre.
function uniqueKeys<T extends { id: string }>(items: T[], keyOf: (item: T) => string): [string, T][] {
  const used = new Set<string>()
  return items.map((item) => {
    const key = used.has(keyOf(item)) ? item.id : keyOf(item)
    used.add(key)
    return [key, item]
  })
}

export function buildSheet(phase: PhaseWithWeeks): Sheet {
  const weeks = phase.weeks
  const sessions = weeks.map((w) => new Map(uniqueKeys([...w.sessions].sort(byOrder), (s) => s.slot_key)))
  let line = 0

  const slots = mergeOrder(sessions.map((m) => [...m.keys()])).map((slotKey): SheetSlot => {
    const perWeek: (SessionWithBlocks | null)[] = sessions.map((m) => m.get(slotKey) ?? null)
    const blocks = perWeek.map(
      (s) => new Map(uniqueKeys([...(s?.session_blocks ?? [])].sort(byOrder), (b) => b.row_key))
    )
    const first = perWeek.find((s) => s != null)
    return {
      key: slotKey,
      name: first?.name ?? 'Séance',
      dayOfWeek: first?.day_of_week ?? null,
      sessions: perWeek,
      rows: mergeOrder(blocks.map((m) => [...m.keys()])).map((key) => {
        const cells = blocks.map((m) => m.get(key) ?? null)
        return { key, slotKey, line: ++line, exerciseId: cells.find((c) => c != null)!.exercise_id, cells }
      }),
    }
  })

  return { phase, weeks, slots, rows: slots.flatMap((s) => s.rows) }
}

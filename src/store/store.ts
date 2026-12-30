import { supabase } from '../lib/supabase'
import { applyOp, emptyTables, invertOp, TABLES, type Op, type TableName, type Tables } from './tables'

// Toutes les donnees de l'utilisateur vivent en memoire. Une modification
// s'applique tout de suite a l'ecran, puis part vers Supabase par une file
// d'attente gardee dans localStorage : sans reseau, rien n'est perdu.

export type Status = 'loading' | 'ready' | 'needs-migration' | 'error'

export interface State {
  tables: Tables
  status: Status
  error: string | null
  pending: number
  offline: boolean
  canUndo: boolean
  missing: TableName | null // premiere table absente ou incomplete
}

let state: State = {
  tables: emptyTables(), status: 'loading', error: null, pending: 0, offline: false, canUndo: false, missing: null,
}
const listeners = new Set<() => void>()
let userId: string | null = null
let queue: Op[] = []
let undoStack: Op[][] = []
let flushing = false
let loading = false
let lastLoad = 0
let retryTimer: ReturnType<typeof setTimeout> | undefined
let cacheTimer: ReturnType<typeof setTimeout> | undefined

export const getState = () => state
export const subscribe = (fn: () => void) => {
  listeners.add(fn)
  return () => void listeners.delete(fn)
}
export const currentUserId = () => userId ?? ''

function set(patch: Partial<State>) {
  state = { ...state, ...patch }
  listeners.forEach((fn) => fn())
}

const queueKey = () => `musclorg:file:${userId}`
const cacheKey = () => `musclorg:cache:${userId}`

function readJson<T>(key: string): T | null {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null') as T | null
  } catch {
    return null
  }
}

function persistQueue() {
  try {
    if (queue.length) localStorage.setItem(queueKey(), JSON.stringify(queue))
    else localStorage.removeItem(queueKey())
  } catch {
    // Plus de place : on sacrifie le cache, qui se recharge, pas la file.
    localStorage.removeItem(cacheKey())
    try {
      localStorage.setItem(queueKey(), JSON.stringify(queue))
    } catch {
      set({ error: 'Stockage du navigateur plein : garde cette page ouverte jusqu’à la synchronisation.' })
    }
  }
}

function saveCacheSoon() {
  clearTimeout(cacheTimer)
  cacheTimer = setTimeout(() => {
    if (!userId || state.status !== 'ready') return
    try {
      localStorage.setItem(cacheKey(), JSON.stringify(state.tables))
    } catch {
      localStorage.removeItem(cacheKey())
    }
  }, 800)
}

export async function start(uid: string) {
  if (userId === uid) return
  userId = uid
  queue = readJson<Op[]>(queueKey()) ?? []
  undoStack = []
  const cached = readJson<Tables>(cacheKey())
  set({
    tables: cached ? { ...emptyTables(), ...cached } : emptyTables(),
    status: cached ? 'ready' : 'loading',
    error: null,
    pending: queue.length,
    canUndo: false,
  })
  await flush()
  await load()
}

export function stop() {
  if (!userId) return
  localStorage.removeItem(cacheKey())
  clearTimeout(cacheTimer)
  clearTimeout(retryTimer)
  userId = null
  queue = []
  undoStack = []
  set({ tables: emptyTables(), status: 'loading', error: null, pending: 0, canUndo: false })
}

const PAGE = 1000

async function fetchTable(table: TableName): Promise<unknown[]> {
  const rows: unknown[] = []
  // PostgREST plafonne chaque reponse a 1000 lignes.
  for (let from = 0; ; from += PAGE) {
    const { data, error, status } = await supabase
      .from(table)
      .select('*')
      .order('id')
      .range(from, from + PAGE - 1)
    if (error) throw Object.assign(new Error(error.message), { code: error.code, status, table })
    rows.push(...data)
    if (data.length < PAGE) return rows
  }
}

const isTransient = (status: number) => status === 0 || status === 401 || status === 408 || status === 429 || status >= 500

export async function load() {
  if (!userId || loading) return
  loading = true
  const uid = userId
  try {
    const results = await Promise.all(TABLES.map(fetchTable))
    if (uid !== userId) return
    let tables = Object.fromEntries(TABLES.map((t, i) => [t, results[i]])) as unknown as Tables
    // Le schema v2 est-il en place ? (une table vide ne permet pas de le voir)
    const blocks = tables.session_blocks
    if (blocks.length && !('row_key' in blocks[0])) return set({ status: 'needs-migration', missing: 'gyms' })
    if (blocks.length && !('alternatives' in blocks[0])) return set({ status: 'needs-migration', missing: 'session_blocks' })
    for (const op of queue) tables = applyOp(tables, op)
    lastLoad = Date.now()
    set({ tables, status: 'ready', offline: false })
    saveCacheSoon()
  } catch (e) {
    const { code, status = 0, message, table } = e as { code?: string; status?: number; message: string; table?: TableName }
    if (code === 'PGRST205' || code === '42P01') set({ status: 'needs-migration', missing: table ?? null })
    else if (state.status === 'ready') set({ offline: isTransient(status) })
    else set({ status: 'error', error: message })
  } finally {
    loading = false
  }
}

// Les dates de creation sont celles de la base.
const forInsert = (rows: Extract<Op, { kind: 'insert' }>['rows']) =>
  rows.map(({ created_at: _c, updated_at: _u, ...row }) => row) as never

const UNIQUE: Partial<Record<TableName, string>> = {
  set_logs: 'workout_log_id,session_block_id,set_index',
  body_weights: 'user_id,measured_on',
}

async function send(op: Op) {
  if (op.kind === 'insert') {
    // Une serie se reconnait a (seance, bloc, numero) : deux appareils peuvent
    // l'avoir creee chacun de leur cote.
    const key = UNIQUE[op.table]
    return key
      ? supabase.from(op.table).upsert(forInsert(op.rows), { onConflict: key })
      : supabase.from(op.table).insert(forInsert(op.rows))
  }
  if (op.kind === 'update') return supabase.from(op.table).update(op.patch as never).eq('id', op.id)
  return supabase.from(op.table).delete().in('id', op.ids)
}

// La meme seance a deja ete ouverte sur un autre appareil : on rattache les
// series en attente a celle qui existe en base.
async function adoptExistingLog(op: Extract<Op, { kind: 'insert' }>) {
  const mine = op.rows[0]
  const { data } = await supabase
    .from('workout_logs').select('id')
    .eq('session_id', mine.session_id as string).eq('performed_on', mine.performed_on as string)
    .eq('user_id', mine.user_id as string).maybeSingle()
  if (!data || data.id === mine.id) return
  queue = JSON.parse(JSON.stringify(queue).replaceAll(mine.id, data.id as string)) as Op[]
  persistQueue()
  await load()
}

export async function flush() {
  if (flushing || !userId) return
  flushing = true
  clearTimeout(retryTimer)
  const uid = userId
  try {
    while (queue.length && uid === userId) {
      const op = queue[0]
      const { error, status } = await send(op)
      if (uid !== userId) return
      if (error && isTransient(status)) {
        set({ offline: true })
        retryTimer = setTimeout(flush, 8000)
        return
      }
      queue.shift()
      persistQueue()
      set({ pending: queue.length, offline: false })
      // 23505 sur un insert : le plus souvent l'envoi precedent etait passe et
      // seule la reponse s'etait perdue.
      if (error?.code === '23505' && op.kind === 'insert') {
        if (op.table === 'workout_logs') await adoptExistingLog(op)
      } else if (error) {
        set({ error: `Modification refusée par la base : ${error.message}` })
        undoStack = []
        set({ canUndo: false })
        await load()
      }
    }
  } finally {
    flushing = false
  }
}

function enqueue(ops: Op[]) {
  for (const op of ops) {
    const last = queue[queue.length - 1]
    // Frappes successives sur la meme ligne : un seul envoi. La tete de file
    // peut etre en cours d'envoi, on n'y touche pas.
    if (
      queue.length > 1 && op.kind === 'update' && last.kind === 'update' &&
      last.table === op.table && last.id === op.id
    ) {
      queue[queue.length - 1] = { ...last, patch: { ...last.patch, ...op.patch } }
    } else {
      queue.push(op)
    }
  }
  persistQueue()
  set({ pending: queue.length })
  saveCacheSoon()
  void flush()
}

function apply(ops: Op[]) {
  let tables = state.tables
  for (const op of ops) tables = applyOp(tables, op)
  set({ tables })
}

export function mutate(ops: Op[], { undo = false } = {}) {
  if (!ops.length) return
  if (undo) {
    let tables = state.tables
    const inverse: Op[] = []
    for (const op of ops) {
      const inv = invertOp(tables, op)
      if (inv) inverse.unshift(inv)
      tables = applyOp(tables, op)
    }
    undoStack = [...undoStack.slice(-49), inverse]
  } else if (ops.some((op) => op.kind === 'delete')) {
    undoStack = []
  }
  apply(ops)
  set({ canUndo: undoStack.length > 0 })
  enqueue(ops)
}

export function undo() {
  const ops = undoStack.pop()
  if (!ops) return
  apply(ops)
  set({ canUndo: undoStack.length > 0 })
  enqueue(ops)
}

export const dismissError = () => set({ error: null })

window.addEventListener('online', () => void flush())
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible' || !userId) return
  void flush().then(() => {
    // Un autre appareil a pu ecrire entre-temps.
    if (!queue.length && Date.now() - lastLoad > 5 * 60_000) void load()
  })
})

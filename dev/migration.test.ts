import { beforeAll, describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
// @ts-expect-error module JS sans types
import { asUser, createDb } from './server.mjs'

type Db = { query: (q: string, p?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>; exec: (q: string) => Promise<unknown> }
let db: Db
let demo: string
let other: string
const count = async (q: string) => Number((await db.query(q)).rows[0].n)
const sql = readFileSync(new URL('../supabase/migration_v2.sql', import.meta.url), 'utf8')
const KEPT = ['programs', 'weeks', 'sessions', 'session_blocks', 'workout_logs', 'set_logs']
const before: Record<string, unknown> = {}

beforeAll(async () => {
  db = await createDb({ migrate: false })
  for (const t of KEPT) before[t] = (await db.query(`select * from ${t} order by id`)).rows
  await db.exec(sql)
  const users = (await db.query('select id, email from auth.users order by email desc')).rows
  demo = users[0].id as string
  other = users[1].id as string
}, 30_000)

describe('migration v2', () => {
  it('ne modifie aucune valeur existante', async () => {
    for (const t of KEPT) {
      const rows = before[t] as Record<string, unknown>[]
      const after = (await db.query(`select ${Object.keys(rows[0]).join(',')} from ${t} order by id`)).rows
      expect(after).toEqual(rows)
    }
  })
  it('rattache les seances et les exercices d\'une semaine a l\'autre', async () => {
    expect(await count('select count(distinct slot_key) n from sessions')).toBe(2)
    expect(await count('select count(distinct row_key) n from session_blocks')).toBe(5)
    expect(await count('select count(*) n from (select 1 from session_blocks b join sessions s on s.id = b.session_id group by s.week_id, b.row_key having count(*) > 1) x')).toBe(0)
  })
  it('peut etre relancee sans rien casser', async () => {
    const keys = async () => (await db.query('select id, row_key from session_blocks order by id')).rows
    const first = await keys()
    await db.exec(sql)
    expect(await keys()).toEqual(first)
  })
  it('les insertions de la v1 marchent encore', async () => {
    await asUser(db, demo, (tx: Db) => tx.query(`insert into sessions (week_id, name, order_index) select id, 'v1', 9 from weeks limit 1`))
    await db.query(`delete from sessions where name = 'v1'`)
  })
  it('chacun ne voit et ne touche que ses salles et equivalences', async () => {
    const add = (uid: string, owner: string) =>
      asUser(db, uid, (tx: Db) => tx.query('insert into gyms (user_id, name) values ($1, $2) returning id', [owner, 'Salle']))
    const gym = (await add(demo, demo)).rows[0].id
    await expect(add(other, demo)).rejects.toThrow(/row-level security/)
    expect((await asUser(db, other, (tx: Db) => tx.query('select * from gyms'))).rows).toHaveLength(0)
    const exercise = (await db.query('select id from exercises limit 1')).rows[0].id
    const variant = (uid: string) =>
      asUser(db, uid, (tx: Db) => tx.query('insert into exercise_variants (user_id, exercise_id, gym_id) values ($1, $2, $3)', [uid, exercise, gym]))
    await expect(variant(other)).rejects.toThrow(/row-level security/)
    await variant(demo)
  })
})

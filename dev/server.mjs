// Faux Supabase pour developper sans toucher aux vraies donnees : un Postgres
// en memoire (PGlite) derriere le strict necessaire de l'API utilisee par l'app.
// Tout est perdu a l'arret. Lancement : npm run dev:local
import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'

const sql = (path) => readFileSync(new URL(path, import.meta.url), 'utf8')
const port = Number(process.env.DB_PORT ?? 54321)

export async function createDb({ migrate = true } = {}) {
  const db = new PGlite()
  await db.exec(sql('./schema_v1.sql'))
  await db.exec(sql('./seed_v1.sql'))
  if (migrate) {
    await db.exec(sql('../supabase/migration_v2.sql'))
    await db.exec(sql('../supabase/migration_v3.sql'))
    await db.exec(sql('../supabase/migration_v4.sql'))
  }
  return db
}

export async function asUser(db, uid, run) {
  return db.transaction(async (tx) => {
    await tx.query(`select set_config('request.uid', $1, true)`, [uid ?? ''])
    await tx.exec(`set local role ${uid ? 'authenticated' : 'anon'}`)
    return run(tx)
  })
}

const id = (name) => `"${name.replace(/[^a-z_]/g, '')}"`

// Laisse Postgres convertir le JSON vers les types des colonnes.
const insertSql = (table, columns) =>
  `insert into ${id(table)} (${columns.map(id)}) select ${columns.map(id)} from json_populate_recordset(null::${id(table)}, $1::json)`

async function rest(db, uid, method, table, params, body) {
  return asUser(db, uid, async (tx) => {
    if (method === 'GET') {
      const where = [...params].filter(([k]) => !['select', 'order', 'offset', 'limit'].includes(k))
      const q = `select * from ${id(table)} ${where.length ? 'where ' + where.map(([k], i) => `${id(k)}::text = $${i + 1}`).join(' and ') : ''}
        order by ${id((params.get('order') ?? 'id').split('.')[0])} offset ${Number(params.get('offset') ?? 0)} limit ${Math.min(1000, Number(params.get('limit') ?? 1000))}`
      const { rows } = await tx.query(`select coalesce(json_agg(t), '[]')::text as j from (${q}) t`, where.map(([, v]) => v.replace(/^eq\./, '')))
      return rows[0].j
    }
    if (method === 'POST') {
      const rows = [body].flat()
      const columns = Object.keys(rows[0])
      const conflict = params.get('on_conflict')
      const update = conflict ? ` on conflict (${conflict.split(',').map(id)}) do update set ${columns.map((c) => `${id(c)} = excluded.${id(c)}`)}` : ''
      await tx.query(insertSql(table, columns) + update, [JSON.stringify(rows)])
      return null
    }
    const target = params.get('id') ?? ''
    if (method === 'PATCH') {
      const columns = Object.keys(body)
      await tx.query(
        `update ${id(table)} t set ${columns.map((c) => `${id(c)} = n.${id(c)}`)} from json_populate_record(null::${id(table)}, $1::json) n where t.id = $2`,
        [JSON.stringify(body), target.replace(/^eq\./, '')]
      )
      return null
    }
    await tx.query(`delete from ${id(table)} where id = any($1::uuid[])`, [target.replace(/^in\.\(|\)$/g, '').split(',').map((s) => s.replaceAll('"', ''))])
    return null
  })
}

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')
function sessionFor(user) {
  const exp = Math.floor(Date.now() / 1000) + 86400
  return {
    access_token: `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: user.id, exp, role: 'authenticated', email: user.email })}.local`,
    token_type: 'bearer', expires_in: 86400, expires_at: exp, refresh_token: user.id,
    user: { id: user.id, email: user.email, aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() },
  }
}

if (process.argv[1]?.endsWith('server.mjs')) {
  const db = await createDb()
  createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost')
    res.setHeader('access-control-allow-origin', '*')
    res.setHeader('access-control-allow-headers', '*')
    res.setHeader('access-control-allow-methods', '*')
    if (req.method === 'OPTIONS') return res.end()
    let raw = ''
    for await (const chunk of req) raw += chunk
    const reply = (status, value) => {
      res.writeHead(status, { 'content-type': 'application/json' })
      res.end(value == null ? '' : typeof value === 'string' ? value : JSON.stringify(value))
    }
    try {
      const body = raw ? JSON.parse(raw) : null
      if (url.pathname === '/auth/v1/token') {
        const refresh = url.searchParams.get('grant_type') === 'refresh_token'
        const { rows } = await db.query(
          refresh ? 'select * from auth.users where id::text = $1' : 'select * from auth.users where email = $1 and password = $2',
          refresh ? [body.refresh_token] : [body.email, body.password]
        )
        return rows[0] ? reply(200, sessionFor(rows[0])) : reply(400, { code: 'invalid_credentials', msg: 'Invalid login credentials' })
      }
      if (url.pathname.startsWith('/auth/v1/')) return reply(204)
      const token = (req.headers.authorization ?? '').split('.')[1]
      const uid = token ? (JSON.parse(Buffer.from(token, 'base64url').toString()).sub ?? null) : null
      const table = url.pathname.replace('/rest/v1/', '')
      const out = await rest(db, uid, req.method, table, url.searchParams, body)
      reply(req.method === 'GET' ? 200 : req.method === 'POST' ? 201 : 204, out)
    } catch (e) {
      console.error(req.method, url.pathname, e.message)
      reply(e.code === '23505' ? 409 : 400, { code: e.code ?? 'XX000', message: e.message })
    }
  }).listen(port, () => console.log(`Faux Supabase sur http://localhost:${port} (demo@musclorg.test / demo1234)`))
}

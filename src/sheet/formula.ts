// Petit langage de formules du tableur : analyse et calcul, sans rien savoir
// de l'interface ni de la base.

export class FormulaError extends Error {}

export type Metric = 'sets' | 'reps' | 'kg' | 'reel' | 'rreps' | 'ok' | 'rpe'

export interface Ref {
  // Semaine absolue (S3), n-ieme semaine normale en arriere (prec, prec2),
  // decalage brut decharges comprises (S-2), ou semaine de la cellule
  week: { type: 'abs' | 'prev' | 'back'; n: number } | { type: 'last' } | { type: 'same' }
  // Cle de la ligne visee, null = ligne de la cellule
  row: string | null
  metric: Metric | null
  set: number | null // .kg2 : la deuxieme serie seulement
}

export interface Scope {
  ref(ref: Ref): number
  pr(): number
}

type Token =
  | { t: 'num'; v: number }
  | { t: 'ref'; v: Ref }
  | { t: 'fn'; v: string }
  | { t: 'pr' }
  | { t: 'op'; v: string }

const METRICS: Record<string, Metric> = {
  kg: 'kg',
  charge: 'kg',
  reps: 'reps',
  series: 'sets',
  sets: 'sets',
  reel: 'reel',
  rreps: 'rreps',
  reussi: 'ok',
  rpe: 'rpe',
}

const FUNCTIONS: Record<string, string> = {
  SI: 'SI',
  IF: 'SI',
  MAX: 'MAX',
  MIN: 'MIN',
  MOYENNE: 'MOYENNE',
  ARRONDI: 'ARRONDI',
  ET: 'ET',
  AND: 'ET',
  OU: 'OU',
  OR: 'OU',
}

const strip = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '')

const NUM = /^\d+(?:[.,]\d+)?/
const WORD = /^(?:([a-z]+?\d*)(L(?:\{[^}]*\}|\d+))|([a-z]+\d*))(?:\.([a-z]+\d*))?/i
const ROW = /^L(?:\{([^}]*)\}|\d+)(?:\.([a-z]+\d*))?/i
const BACK = /^S-(\d+)(L(?:\{[^}]*\}|\d+))?(?:\.([a-z]+\d*))?/i
const OP = /^(<=|>=|<>|[-+*/();<>=%×])/

type Column = Pick<Ref, 'metric' | 'set'>

// "kg", "reel" ou "kg2" (deuxieme serie)
function columnOf(name: string | undefined): Column {
  if (!name) return { metric: null, set: null }
  const [, base, digits] = /^([a-z]+)(\d*)$/i.exec(name)!
  const metric = METRICS[base.toLowerCase()]
  if (!metric) throw new FormulaError(`« .${name} » n'existe pas. Utilise .kg, .reps, .series, .réel, .rreps, .rpe ou .réussi.`)
  if (!digits) return { metric, set: null }
  if (metric === 'sets' || metric === 'ok' || Number(digits) < 1) {
    throw new FormulaError(`« .${name} » n'existe pas. Un numéro de série va avec .kg, .reps, .réel ou .rreps.`)
  }
  return { metric, set: Number(digits) }
}

function rowOf(text: string | undefined): string | null {
  if (!text) return null
  const key = /\{([^}]*)\}/.exec(text)?.[1]
  if (key == null) throw new FormulaError(`La ligne ${text} n'existe pas.`)
  return key
}

function tokenize(source: string): Token[] {
  let s = strip(source)
  const out: Token[] = []
  while ((s = s.trimStart())) {
    let m: RegExpExecArray | null
    if ((m = NUM.exec(s))) {
      out.push({ t: 'num', v: Number(m[0].replace(',', '.')) })
    } else if ((m = ROW.exec(s))) {
      if (m[1] == null) throw new FormulaError(`La ligne ${m[0]} n'existe pas.`)
      out.push({ t: 'ref', v: { week: { type: 'same' }, row: m[1], ...columnOf(m[2]) } })
    } else if ((m = BACK.exec(s))) {
      out.push({ t: 'ref', v: { week: { type: 'back', n: Number(m[1]) }, row: rowOf(m[2]), ...columnOf(m[3]) } })
    } else if ((m = OP.exec(s))) {
      out.push({ t: 'op', v: m[0] === '×' ? '*' : m[0] })
    } else if ((m = WORD.exec(s))) {
      out.push(word(m))
    } else {
      throw new FormulaError(`Caractère inattendu : « ${s[0]} ».`)
    }
    s = s.slice(m[0].length)
  }
  return out
}

function word(m: RegExpExecArray): Token {
  const base = m[1] ?? m[3]
  const name = base.toUpperCase()
  const row = rowOf(m[2])
  const column = columnOf(m[4])
  const week = /^S(\d+)$/.exec(name)
  if (week) return { t: 'ref', v: { week: { type: 'abs', n: Number(week[1]) }, row, ...column } }
  const prev = /^PREC(\d*)$/.exec(name)
  if (prev && prev[1] !== '0') return { t: 'ref', v: { week: { type: 'prev', n: Number(prev[1] || 1) }, row, ...column } }
  if (!row && name === 'DERN') return { t: 'ref', v: { week: { type: 'last' }, row, ...column } }
  if (!row && !column.metric) {
    if (name === 'PR') return { t: 'pr' }
    if (FUNCTIONS[name]) return { t: 'fn', v: FUNCTIONS[name] }
    if (METRICS[base.toLowerCase().replace(/\d+$/, '')]) {
      const own = columnOf(base)
      // reel, rreps, rpe et reussi seuls : ce qui a ete fait la fois precedente.
      // kg, reps, series seuls : une autre colonne de la meme cellule.
      const done = own.metric === 'reel' || own.metric === 'rreps' || own.metric === 'ok' || own.metric === 'rpe'
      return { t: 'ref', v: { week: done ? { type: 'prev', n: 1 } : { type: 'same' }, row, ...own } }
    }
  }
  throw new FormulaError(`« ${m[0]} » n'est pas reconnu.`)
}

// "+2,5", "-10%" et "x0,9" s'appliquent a la semaine precedente.
export function expandShorthand(raw: string): string {
  const s = raw.trim()
  if (s.startsWith('=')) return s
  if (/^[+-]/.test(s)) return `=prec${s}`
  if (/^[x×*]\s*\d/i.test(s)) return `=prec*${s.slice(1).trim()}`
  return s
}

type Value = { v: number; pct: boolean }
type Node = (scope: Scope) => Value

const plain = (v: number): Value => ({ v, pct: false })
const real = (x: Value) => (x.pct ? x.v / 100 : x.v)

export function compile(source: string): (scope: Scope) => number {
  const tokens = tokenize(source.replace(/^\s*=/, ''))
  let i = 0
  const peek = (...ops: string[]) => {
    const t = tokens[i]
    return t?.t === 'op' && ops.includes(t.v) ? t.v : null
  }
  const expect = (op: string) => {
    if (!peek(op)) throw new FormulaError(op === ')' ? 'Il manque une parenthèse fermante.' : `Il manque « ${op} ».`)
    i++
  }

  function comparison(): Node {
    const left = sum()
    const op = peek('<', '>', '<=', '>=', '=', '<>')
    if (!op) return left
    i++
    const right = sum()
    return (s) => {
      const a = real(left(s))
      const b = real(right(s))
      const ok =
        op === '<' ? a < b : op === '>' ? a > b : op === '<=' ? a <= b : op === '>=' ? a >= b : op === '=' ? a === b : a !== b
      return plain(ok ? 1 : 0)
    }
  }

  function sum(): Node {
    let left = product()
    let op: string | null
    while ((op = peek('+', '-'))) {
      i++
      const a = left
      const b = product()
      const sign = op === '+' ? 1 : -1
      // Comme sur une calculatrice, 100 + 5% donne 105.
      left = (s) => {
        const x = a(s)
        const y = b(s)
        return y.pct && !x.pct ? plain(x.v * (1 + (sign * y.v) / 100)) : plain(real(x) + sign * real(y))
      }
    }
    return left
  }

  function product(): Node {
    let left = unary()
    for (;;) {
      const op = peek('*', '/')
      // "75% PR" se lit 75% * PR
      const implicit = !op && isPercent(i - 1) && startsValue()
      if (!op && !implicit) return left
      if (op) i++
      const a = left
      const b = unary()
      left = (s) => {
        const y = real(b(s))
        if (op !== '/') return plain(real(a(s)) * y)
        if (y === 0) throw new FormulaError('Division par zéro.')
        return plain(real(a(s)) / y)
      }
    }
  }

  const isPercent = (at: number) => {
    const t = tokens[at]
    return t?.t === 'op' && t.v === '%'
  }
  const startsValue = () => {
    const t = tokens[i]
    return t != null && (t.t !== 'op' || t.v === '(')
  }

  function unary(): Node {
    if (peek('-')) {
      i++
      const x = unary()
      return (s) => {
        const y = x(s)
        return { v: -y.v, pct: y.pct }
      }
    }
    if (peek('+')) {
      i++
      return unary()
    }
    const x = primary()
    if (!peek('%')) return x
    i++
    return (s) => ({ v: x(s).v, pct: true })
  }

  function primary(): Node {
    const t = tokens[i++]
    if (!t) throw new FormulaError('La formule est incomplète.')
    if (t.t === 'num') return () => plain(t.v)
    if (t.t === 'ref') return (s) => plain(s.ref(t.v))
    if (t.t === 'pr') return (s) => plain(s.pr())
    if (t.t === 'fn') {
      expect('(')
      const args = [comparison()]
      while (peek(';')) {
        i++
        args.push(comparison())
      }
      expect(')')
      return call(t.v, args)
    }
    if (t.v === '(') {
      const x = comparison()
      expect(')')
      return x
    }
    throw new FormulaError(`« ${t.v} » n'est pas à sa place.`)
  }

  const root = comparison()
  if (i < tokens.length) throw new FormulaError('La formule contient quelque chose en trop.')
  return (s) => real(root(s))
}

function call(name: string, args: Node[]): Node {
  const all = (s: Scope) => args.map((a) => real(a(s)))
  switch (name) {
    case 'SI':
      if (args.length !== 3) throw new FormulaError('SI attend trois valeurs : SI(condition ; alors ; sinon).')
      return (s) => plain(real(args[real(args[0](s)) !== 0 ? 1 : 2](s)))
    // Comme SI, on s'arrete des que la reponse est connue.
    case 'ET':
      return (s) => plain(args.every((a) => real(a(s)) !== 0) ? 1 : 0)
    case 'OU':
      return (s) => plain(args.some((a) => real(a(s)) !== 0) ? 1 : 0)
    case 'MAX':
      return (s) => plain(Math.max(...all(s)))
    case 'MIN':
      return (s) => plain(Math.min(...all(s)))
    case 'MOYENNE':
      return (s) => plain(all(s).reduce((a, b) => a + b, 0) / args.length)
    default:
      return (s) => {
        const [v, step = 1] = all(s)
        if (step <= 0) throw new FormulaError("Le pas d'arrondi doit être positif.")
        return plain(Math.round(v / step + 1e-9) * step)
      }
  }
}

// --- References de lignes ---------------------------------------------------
// A l'ecran une ligne s'appelle L4 ; en base on garde sa cle, L{cle}, pour
// qu'ajouter ou deplacer une ligne ne casse aucune formule.

const LINE_REF = /(?<![a-z])((?:S-?\d+|pr[eé]c\d*)?)L(\d+)(?![\d{])/gi
const KEY_REF = /L\{([^}]*)\}/g

export const toStored = (display: string, keyOfLine: (line: number) => string | undefined) =>
  display.replace(LINE_REF, (_, week: string, line: string) => {
    const key = keyOfLine(Number(line))
    if (!key) throw new FormulaError(`La ligne L${line} n'existe pas.`)
    return `${week}L{${key}}`
  })

export const toDisplay = (stored: string, lineOfKey: (key: string) => number | undefined) =>
  stored.replace(KEY_REF, (_, key: string) => `L${lineOfKey(key) ?? '?'}`)

export const remapRows = (stored: string, map: Map<string, string>) =>
  stored.replace(KEY_REF, (whole, key: string) => (map.has(key) ? `L{${map.get(key)}}` : whole))

// Renumerote les semaines absolues (S3). prec et S-2 dependent de la place de la cellule.
export const remapWeeks = (stored: string, to: (week: number) => number) =>
  stored.replace(/(?<![a-z])S(\d+)(?![\d(])/gi, (whole, w: string) => {
    const k = Number(w)
    return to(k) === k ? whole : `S${to(k)}`
  })

// Suppression de la semaine n : les semaines suivantes reculent d'un cran.
export const dropWeek = (stored: string, n: number) => remapWeeks(stored, (k) => (k > n ? k - 1 : k === n ? 0 : k))

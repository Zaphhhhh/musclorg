export const round = (n: number, step: number) => {
  const r = Math.round(n / step + 1e-9) * step
  return Math.round(r * 1000) / 1000
}

// 82.5 -> "82,5". Deux decimales au plus, sans zero inutile.
export const fmt = (n: number | null | undefined) =>
  n == null ? '' : String(Math.round(n * 100) / 100).replace('.', ',')

export const parseNum = (raw: string): number | null => {
  const s = raw.trim().replace(',', '.')
  if (s === '') return null
  const n = Number(s)
  return Number.isFinite(n) ? n : null
}

const pad = (n: number) => String(n).padStart(2, '0')

// Date locale : toISOString() donnait la veille pour une seance apres minuit.
export const toISO = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
export const todayISO = () => toISO(new Date())
export const fromISO = (iso: string) => new Date(`${iso}T00:00:00`)

export const fmtDate = (iso: string, opts?: Intl.DateTimeFormatOptions) =>
  fromISO(iso).toLocaleDateString('fr-FR', opts ?? { weekday: 'short', day: 'numeric', month: 'short' })

export const fmtClock = (seconds: number) => {
  const abs = Math.abs(seconds)
  const h = Math.floor(abs / 3600)
  const m = Math.floor((abs % 3600) / 60)
  const body = h ? `${h}:${pad(m)}:${pad(abs % 60)}` : `${m}:${pad(abs % 60)}`
  return seconds < 0 ? `+${body}` : body
}

export const fmtDuration = (seconds: number) => {
  const m = Math.round(seconds / 60)
  return m >= 60 ? `${Math.floor(m / 60)} h ${pad(m % 60)}` : `${m} min`
}

export const norm = (s: string) =>
  s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

export const plural = (n: number, word: string) => `${n} ${word}${n > 1 ? 's' : ''}`

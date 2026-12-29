import { useMemo, useState, type FormEvent } from 'react'
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { fmt, fmtDate, fromISO, parseNum, round, todayISO } from '../lib/format'
import { deleteBodyWeight, saveBodyWeight } from '../store/actions'
import { useTables } from '../store/hooks'
import { CloseIcon } from './icons'
import { Button, IconButton, Input, Select } from './ui'

const PERIODS = [
  { value: '90', label: '3 derniers mois' }, { value: '365', label: '12 derniers mois' }, { value: '', label: 'Tout' },
]

// Graduations regulieres en kilos entiers, serrees autour des pesees.
function kgTicks(values: number[]): number[] {
  if (!values.length) return [0, 1]
  const [min, max] = [Math.min(...values), Math.max(...values)]
  const step = [1, 2, 5, 10, 20, 50].find((s) => (max - min) / s <= 5) ?? 100
  const from = Math.floor((min - 0.3) / step)
  const to = Math.ceil((max + 0.3) / step)
  return Array.from({ length: to - from + 1 }, (_, i) => (from + i) * step)
}

export function BodyWeightView() {
  const { body_weights } = useTables()
  const [date, setDate] = useState(todayISO)
  const [kg, setKg] = useState('')
  const [period, setPeriod] = useState('90')
  const all = useMemo(() => [...body_weights].sort((a, b) => a.measured_on.localeCompare(b.measured_on)), [body_weights])
  const value = parseNum(kg)
  const valid = value != null && value >= 20 && value <= 400 && date !== '' && date <= todayISO()

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!valid) return
    saveBodyWeight(date, round(value, 0.1))
    setKg('')
    setDate(todayISO())
  }

  const shown = useMemo(() => {
    if (!period || !all.length) return all
    const from = fromISO(all[all.length - 1].measured_on).getTime() - Number(period) * 864e5
    return all.filter((w) => fromISO(w.measured_on).getTime() >= from)
  }, [all, period])
  const points = shown.map((w) => ({ x: fromISO(w.measured_on).getTime(), kg: w.weight_kg, date: w.measured_on }))
  const change = shown.length > 1 ? round(shown[shown.length - 1].weight_kg - shown[0].weight_kg, 0.1) : null
  const ticks = kgTicks(shown.map((w) => w.weight_kg))

  return (
    <>
      <form onSubmit={submit} className="flex items-end gap-2 md:gap-3">
        <div className="w-22 shrink-0 md:w-32"><Input label="Poids (kg)" inputMode="decimal" value={kg} onChange={(e) => setKg(e.target.value)} placeholder={fmt(all[all.length - 1]?.weight_kg)} /></div>
        <div className="min-w-0 flex-1 md:max-w-44"><Input label="Date" type="date" max={todayISO()} value={date} onChange={(e) => setDate(e.target.value)} /></div>
        <Button type="submit" variant="primary" disabled={!valid}>Ajouter</Button>
      </form>
      {!all.length ? (
        <p className="max-w-prose leading-relaxed text-dim">Ajoute une première pesée. Elle sert aussi à calculer la vraie charge sur les tractions et les dips, si tu coches « Mon poids de corps compte dans la charge » dans la fiche de l'exercice.</p>
      ) : (
        <section className="flex flex-col gap-4 rounded-lg bg-panel p-4 md:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg">{fmt(all[all.length - 1].weight_kg)} kg</h2>
              <p className="text-sm text-dim">
                {fmtDate(all[all.length - 1].measured_on, { day: 'numeric', month: 'long', year: 'numeric' })}
                {change != null && `, ${change > 0 ? '+' : change < 0 ? '−' : ''}${fmt(Math.abs(change))} kg sur la période`}
              </p>
            </div>
            <div className="w-48"><Select aria-label="Période" value={period} onChange={(e) => setPeriod(e.target.value)} options={PERIODS} /></div>
          </div>
          {points.length > 1 && (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={points} margin={{ top: 12, right: 14, bottom: 0, left: 0 }}>
                  <CartesianGrid stroke="#34383c" vertical={false} />
                  <XAxis
                    dataKey="x" type="number" scale="time" domain={['dataMin', 'dataMax']} padding={{ left: 14, right: 14 }} minTickGap={28}
                    tickFormatter={(v: number) => new Date(v).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })}
                    stroke="#34383c" tick={{ fill: '#a2a6a9', fontSize: 13 }} tickLine={false}
                  />
                  <YAxis
                    domain={[ticks[0], ticks[ticks.length - 1]]} ticks={ticks} interval={0}
                    width={40} axisLine={false} tickLine={false} tick={{ fill: '#a2a6a9', fontSize: 13 }}
                  />
                  <Tooltip
                    isAnimationActive={false} cursor={{ stroke: '#a2a6a9', strokeWidth: 1 }}
                    content={({ active, payload }) => {
                      const p = payload?.[0]?.payload as (typeof points)[number] | undefined
                      return active && p ? (
                        <div className="rounded-md border border-line bg-bg px-3 py-2 text-sm">
                          <p className="font-semibold">{fmt(p.kg)} kg</p>
                          <p className="text-dim">{fmtDate(p.date)}</p>
                        </div>
                      ) : null
                    }}
                  />
                  <Line
                    dataKey="kg" type="linear" stroke="#338ced" strokeWidth={2} isAnimationActive={false}
                    dot={points.length > 40 ? false : { r: 4, fill: '#338ced', stroke: '#1b1d1f', strokeWidth: 2 }} activeDot={{ r: 6, fill: '#338ced', stroke: '#1b1d1f', strokeWidth: 2 }}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
          <details open={all.length < 6}>
            <summary className="cursor-pointer py-1 text-sm text-dim">Toutes les pesées ({all.length})</summary>
            <ul className="mt-1 max-h-80 divide-y divide-line overflow-y-auto">
              {[...all].reverse().map((w) => (
                <li key={w.id} className="flex items-center justify-between gap-3">
                  <span className="text-dim">{fmtDate(w.measured_on, { day: 'numeric', month: 'long', year: 'numeric' })}</span>
                  <span className="flex items-center gap-2">
                    {fmt(w.weight_kg)} kg
                    <IconButton label={`Supprimer la pesée du ${fmtDate(w.measured_on)}`} onClick={() => deleteBodyWeight(w.id)}><CloseIcon size={16} /></IconButton>
                  </span>
                </li>
              ))}
            </ul>
          </details>
        </section>
      )}
    </>
  )
}

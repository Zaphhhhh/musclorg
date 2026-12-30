import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Button, Checkbox, Input, Modal, Select, ask } from '../components/ui'
import { lastGym } from '../lib/current'
import { fmtDate, todayISO } from '../lib/format'
import { toGym } from '../lib/gyms'
import { exerciseIn, optionsOf } from '../lib/options'
import { deleteLog, saveSession, type SessionRow } from '../store/actions'
import { useGyms, type Lookup } from '../store/hooks'
import type { Evaluator } from './evaluate'
import type { Sheet, SheetSlot } from './model'
import { optionSets } from './optionLoad'
import { guessDate, parsePerf, perfText, type DoneSet } from './perf'
import { summarize } from './summary'

interface Draft { reps: string; kg: string; done: boolean }

// Noter une seance faite sans l'app, ou corriger une seance d'un coup.
export function LogForm({ sheet, evaluator, lookup, slot, week, focusRow, onClose }: {
  sheet: Sheet; evaluator: Evaluator; lookup: Lookup; slot: SheetSlot; week: number; focusRow: string | null; onClose: () => void
}) {
  const gyms = useGyms()
  const session = slot.sessions[week]!
  const doneLog = (id: string | undefined) =>
    (id && lookup.logsBySession.get(id)?.find((l) => lookup.setsByLog.get(l.id)?.some((s) => s.completed))) || null
  const log = doneLog(session.id)

  const [date, setDate] = useState(() => log?.performed_on ?? guessDate(slot.sessions.map((s) => doneLog(s?.id)?.performed_on ?? null), week, todayISO()))
  const [gymId, setGymId] = useState(() => (log ? log.gym_id : gyms.find((g) => g.id === lastGym())?.id ?? gyms[0]?.id) ?? '')

  const [picked, setPicked] = useState<Record<string, string>>({}) // ligne -> exercice choisi ici

  const rows = slot.rows.flatMap((row) => {
    const block = row.cells[week]
    if (!block) return []
    const saved = (log ? (lookup.setsByLog.get(log.id) ?? []) : [])
      .filter((s) => s.completed && s.session_block_id === block.id).sort((a, b) => a.set_index - b.set_index)
    const known = saved.length ? (saved.find((s) => s.exercise_id)?.exercise_id ?? block.exercise_id) : null
    const exerciseId = picked[row.key] ?? known ?? exerciseIn(block, gymId)
    const swapped = exerciseId === block.exercise_id ? null : exerciseId
    const choices = [...new Set([block.exercise_id, ...optionsOf(block).map((a) => a.exercise_id), exerciseId])]
      .map((value) => ({ value, label: lookup.variantOf(value, gymId || null)?.name || lookup.exercises.get(value)?.name || 'Exercice' }))
    const variant = lookup.variantOf(exerciseId, gymId || null)
    const planned = (swapped ? optionSets({ sheet, evaluator, lookup, row, week, exerciseId, date }) : evaluator.plannedSets(row.key, week))
      .map((s) => ({ reps: s.reps, ref: s.kg, kg: toGym(s.kg, variant) }))
    return [{ key: row.key, block, saved, swapped, exerciseId, choices, moved: known != null && known !== exerciseId, planned, name: variant?.name || lookup.exercises.get(exerciseId)?.name || 'Exercice' }]
  })
  type Row = (typeof rows)[number]
  const initial = (r: Row): Draft => ({ ...(r.saved.length && !r.block.no_sets_mode ? perfText(r.saved.map((s) => ({ reps: s.actual_reps, kg: s.actual_weight }))) : { reps: '', kg: '' }), done: r.saved.length > 0 })
  const [drafts, setDrafts] = useState<Record<string, Draft>>({})
  const draftOf = (r: Row) => drafts[r.key] ?? initial(r)
  const patch = (r: Row, p: Partial<Draft>) => setDrafts((d) => ({ ...d, [r.key]: { ...draftOf(r), ...p } }))
  const asPlanned = (r: Row): Draft => ({ ...perfText(r.planned), done: true })

  const body = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = focusRow && body.current?.querySelector<HTMLElement>(`[data-row="${focusRow}"]`)
    if (!el) return
    el.scrollIntoView({ block: 'center' })
    el.querySelector('input')?.focus()
  }, [focusRow])

  const read = (r: Row): { sets: DoneSet[] | null; error?: string } => {
    const d = draftOf(r)
    if (r.block.no_sets_mode) return { sets: d.done ? [] : null }
    try {
      return { sets: parsePerf(d.reps, d.kg, r.planned.length) }
    } catch (e) {
      return { sets: null, error: (e as Error).message }
    }
  }
  const results = rows.map((r) => ({ r, ...read(r) }))
  const filled = results.some((x) => x.sets)
  const taken = lookup.logsBySession.get(session.id)?.some((l) => l.id !== log?.id && l.performed_on === date && lookup.setsByLog.get(l.id)?.some((s) => s.completed))
  const dateError = !date || date > todayISO() ? 'Choisis une date passée ou celle du jour.' : taken ? 'Cette séance est déjà notée à cette date.' : null
  const valid = !dateError && results.every((x) => !x.error) && (filled || !!log)

  const save = async () => {
    if (!filled && log) {
      if (!(await ask({ title: `Effacer ${slot.name} du ${fmtDate(log.performed_on)} ?`, body: "Il ne reste aucune perf : la séance disparaîtra de ton historique. C'est définitif.", action: 'Effacer la séance' }))) return
      deleteLog(log.id)
      return onClose()
    }
    // Seules les lignes modifiees sont reecrites : notes et RPE des autres restent.
    const changed = results.flatMap(({ r, sets }): SessionRow[] => {
      const [now, was] = [draftOf(r), initial(r)]
      if (!r.moved && now.reps === was.reps && now.kg === was.kg && now.done === was.done) return []
      const list = r.block.no_sets_mode ? (sets ? [{ reps: null, kg: null }] : []) : (sets ?? [])
      return [{
        blockId: r.block.id, exerciseId: r.swapped, exerciseChanged: r.moved,
        sets: list.map((s, i) => ({ ...s, planned_reps: r.planned[i]?.reps ?? null, planned_weight: r.planned[i]?.kg ?? null, planned_ref_weight: r.planned[i]?.ref ?? null })),
      }]
    })
    saveSession({ sessionId: session.id, logId: log?.id ?? null, date, gymId: gymId || null, rows: changed })
    onClose()
  }

  return (
    <Modal
      title={`${slot.name.trim()}, S${week + 1}`} onClose={onClose}
      footer={
        <>
          <Link to={`/train/${session.id}?date=${log?.performed_on ?? date}`} className="mr-auto"><Button variant="ghost">Série par série</Button></Link>
          <Button variant="primary" disabled={!valid} onClick={() => void save()}>Enregistrer</Button>
        </>
      }
    >
      <div ref={body} className="flex flex-col gap-4">
        <div className={`grid gap-3 ${gyms.length ? 'grid-cols-2' : ''}`}>
          <Input label="Faite le" type="date" max={todayISO()} value={date} onChange={(e) => setDate(e.target.value)} />
          {gyms.length > 0 && (
            <Select label="Salle" value={gymId} onChange={(e) => setGymId(e.target.value)} options={[...gyms.map((g) => ({ value: g.id, label: g.name })), { value: '', label: 'Sans salle' }]} />
          )}
        </div>
        {dateError && <p role="alert" className="text-sm text-bad">{dateError}</p>}
        <div className="flex items-center justify-between gap-3">
          <p className="text-sm text-dim">Laisse vide ce que tu n'as pas fait.</p>
          <Button size="sm" onClick={() => setDrafts(Object.fromEntries(rows.map((r) => [r.key, r.saved.length ? draftOf(r) : asPlanned(r)])))}>Tout comme prévu</Button>
        </div>
        <ul className="flex flex-col divide-y divide-line border-t border-line">
          {results.map(({ r, sets, error }) => {
            const d = draftOf(r)
            return (
              <li key={r.key} data-row={r.key} className="flex flex-col gap-2 py-3">
                {r.block.no_sets_mode ? (
                  <Checkbox label={`${r.name}${r.block.duration_minutes ? `, ${r.block.duration_minutes} min` : ''}`} checked={d.done} onChange={(done) => patch(r, { done })} />
                ) : (
                  <>
                    <div className="flex items-baseline justify-between gap-3">
                      {r.choices.length > 1
                        ? <Select aria-label="Exercice fait" className="min-w-0 font-semibold" value={r.exerciseId} options={r.choices} onChange={(e) => setPicked({ ...picked, [r.key]: e.target.value })} />
                        : <span className="min-w-0 font-semibold">{r.name}</span>}
                      <button type="button" className="shrink-0 py-1 text-sm text-link underline" onClick={() => patch(r, asPlanned(r))}>Comme prévu</button>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <input className="field" aria-label={`${r.name}, reps`} placeholder={`Reps : ${perfText(r.planned).reps}`} value={d.reps} onChange={(e) => patch(r, { reps: e.target.value })} />
                      <input className="field" aria-label={`${r.name}, kg`} placeholder={`Kg${r.planned.some((p) => p.kg != null) ? ` : ${perfText(r.planned).kg}` : ''}`} value={d.kg} onChange={(e) => patch(r, { kg: e.target.value })} />
                    </div>
                    <p className={`text-sm ${error ? 'text-bad' : 'text-dim'}`} role={error ? 'alert' : undefined}>
                      {error ?? (sets ? `Fait : ${summarize(sets)}` : r.saved.length ? 'Ces séries seront effacées.' : 'Pas fait')}
                    </p>
                  </>
                )}
              </li>
            )
          })}
        </ul>
        <p className="text-[13px] leading-relaxed text-dim">Reps : 8/8/6, 3x8, ou 8 pour toutes les séries prévues. Kg : 80, ou 80/75/75. Ce sont les charges de la salle choisie.</p>
      </div>
    </Modal>
  )
}

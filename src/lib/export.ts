import type { Lookup } from '../store/hooks'
import type { Tables } from '../store/tables'
import { fmt, todayISO } from './format'
import { logRefWeight } from './gyms'

// Sauvegarde complete : toutes les tables, telles qu'en base.
export const toBackup = (tables: Tables) =>
  JSON.stringify({ app: 'musclorg', version: 3, exported_at: new Date().toISOString(), tables }, null, 1)

const HEAD = [
  'Date', 'Programme', 'Cycle', 'Semaine', 'Séance', 'Salle', 'Exercice', 'À la place de', 'Série',
  'Reps prévues', 'Kg prévus', 'Reps', 'Kg', 'RPE', 'Kg (unité du programme)', 'Poids du corps', 'Note',
]

// Un texte qui commence par = + - @ serait execute comme une formule par Excel.
const text = (v: string | null | undefined) => {
  const s = /^[=+\-@\t\r]/.test(v ?? '') ? `'${v}` : (v ?? '')
  return /[";\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s
}

// Une ligne par serie validee. Point-virgule et virgule decimale : c'est ce
// qu'attend un Excel en francais.
export function toCsv(tables: Tables, lookup: Lookup): string {
  const byId = <T extends { id: string }>(rows: T[]) => new Map(rows.map((r) => [r.id, r]))
  const [gyms, sessions, weeks, phases, programs] = [byId(tables.gyms), byId(tables.sessions), byId(tables.weeks), byId(tables.phases), byId(tables.programs)]
  const rows = tables.set_logs
    .filter((s) => s.completed && lookup.logs.has(s.workout_log_id))
    .map((s) => ({ s, log: lookup.logs.get(s.workout_log_id)! }))
    .sort((a, b) => a.log.performed_on.localeCompare(b.log.performed_on) || a.s.created_at.localeCompare(b.s.created_at) || a.s.set_index - b.s.set_index)
    .map(({ s, log }) => {
      const session = sessions.get(log.session_id)
      const week = weeks.get(session?.week_id ?? '')
      const phase = phases.get(week?.phase_id ?? '')
      const exerciseId = lookup.exerciseOfSet(s)
      const exercise = lookup.exercises.get(exerciseId)
      return [
        log.performed_on, text(programs.get(phase?.program_id ?? '')?.name), text(phase?.name), week?.week_number ?? '', text(session?.name),
        text(gyms.get(log.gym_id ?? '')?.name), text(exercise?.name),
        s.exercise_id ? text(lookup.exercises.get(lookup.exerciseOf.get(s.session_block_id) ?? '')?.name) : '',
        s.set_index + 1, s.planned_reps ?? '', fmt(s.planned_weight), s.actual_reps ?? '', fmt(s.actual_weight), fmt(s.actual_rpe),
        fmt(logRefWeight(s, lookup.variantOf(exerciseId, log.gym_id))),
        exercise?.uses_bodyweight ? fmt(lookup.bodyWeightAt(log.performed_on)) : '', text(s.comment),
      ].join(';')
    })
  return [HEAD.join(';'), ...rows].join('\r\n')
}

export function download(kind: 'json' | 'csv', content: string) {
  // Sans cette marque, Excel lit mal les accents.
  const blob = new Blob([kind === 'csv' ? '\uFEFF' : '', content], { type: kind === 'csv' ? 'text/csv;charset=utf-8' : 'application/json' })
  const link = document.createElement('a')
  link.href = URL.createObjectURL(blob)
  link.download = `musclorg-${kind === 'csv' ? 'series' : 'sauvegarde'}-${todayISO()}.${kind}`
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000)
}

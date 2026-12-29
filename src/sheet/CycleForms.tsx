import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button, Checkbox, Input, Label, Modal, Select, ask } from '../components/ui'
import { plural } from '../lib/format'
import { copyCycle, createCycle, deletePhase, updatePhase } from '../store/actions'
import { usePrograms } from '../store/hooks'
import {
  PERIODIZATION_LABELS, PERIODIZATION_TYPES, type PeriodizationType, type PhaseWithWeeks, type ProgramWithTree,
} from '../types/program'
import { useSheet } from './useSheet'

const TYPES = PERIODIZATION_TYPES.map((value) => ({ value, label: PERIODIZATION_LABELS[value] }))

export function CycleForm({ program, source: from, onClose, onCreated }: { program: ProgramWithTree; source?: string; onClose: () => void; onCreated: (id: string) => void }) {
  const programs = usePrograms()
  const sources = programs.flatMap((p) =>
    p.phases.map((phase) => ({ phase, label: p.id === program.id ? phase.name : `${phase.name} (${p.name})` }))
  )
  const lastOwn = program.phases[program.phases.length - 1]
  const [sourceId, setSourceId] = useState(from ?? lastOwn?.id ?? '')
  const source = sources.find((s) => s.phase.id === sourceId)?.phase
  const { sheet, evaluator } = useSheet(source)
  const [name, setName] = useState(`Bloc ${program.phases.length + 1}`)
  const [type, setType] = useState<PeriodizationType>('lineaire')
  const [weeks, setWeeks] = useState(6)
  const [deload, setDeload] = useState<number[]>([6])
  const [fromActual, setFromActual] = useState(true)

  const create = () => {
    onCreated(
      sheet && evaluator
        ? copyCycle(sheet, program, name.trim(), fromActual ? evaluator : null)
        : createCycle(program, { name: name.trim(), type, weeks, deload: deload.filter((d) => d <= weeks) })
    )
    onClose()
  }

  return (
    <Modal title="Nouveau cycle" onClose={onClose} footer={<Button variant="primary" disabled={!name.trim()} onClick={create}>Créer le cycle</Button>}>
      <div className="flex flex-col gap-4">
        <Input label="Nom" value={name} onChange={(e) => setName(e.target.value)} />
        {sources.length > 0 && (
          <Select
            label="Partir de"
            value={sourceId}
            onChange={(e) => setSourceId(e.target.value)}
            options={[{ value: '', label: 'Un cycle vide' }, ...sources.map((s) => ({ value: s.phase.id, label: `Copie de ${s.label}` }))]}
          />
        )}
        {source ? (
          <>
            <Checkbox label="Démarrer aux dernières charges atteintes" checked={fromActual} onChange={setFromActual} />
            <p className="text-sm leading-relaxed text-dim">
              {fromActual
                ? 'Tout le cycle est décalé pour que la semaine 1 parte de tes dernières perfs réelles hors décharge. Les charges en % du record suivent ton record.'
                : 'La semaine 1 reprend les charges de départ du cycle copié.'}
            </p>
          </>
        ) : (
          <>
            <Select label="Périodisation" value={type} options={TYPES} onChange={(e) => setType(e.target.value as PeriodizationType)} />
            <Label label={`Durée : ${plural(weeks, 'semaine')}`}>
              <input
                type="range" min={1} max={16} value={weeks} className="h-11 accent-accent"
                onChange={(e) => {
                  const n = Number(e.target.value)
                  // La decharge de fin suit la derniere semaine.
                  setDeload((d) => d.map((x) => (x === weeks ? n : x)).filter((x) => x <= n))
                  setWeeks(n)
                }}
              />
            </Label>
            <fieldset>
              <legend className="mb-2 text-sm text-dim">Semaines de décharge</legend>
              <div className="flex flex-wrap gap-1.5">
                {Array.from({ length: weeks }, (_, i) => i + 1).map((n) => (
                  <button
                    key={n} type="button" aria-pressed={deload.includes(n)}
                    onClick={() => setDeload((d) => (d.includes(n) ? d.filter((x) => x !== n) : [...d, n]))}
                    className={`size-11 rounded-md text-[15px] ${deload.includes(n) ? 'bg-link font-semibold text-bg' : 'bg-raised text-dim'}`}
                  >
                    S{n}
                  </button>
                ))}
              </div>
            </fieldset>
          </>
        )}
      </div>
    </Modal>
  )
}

export function CycleMenu({ program, phase, onClose, onOpen }: { program: ProgramWithTree; phase: PhaseWithWeeks; onClose: () => void; onOpen: (id: string) => void }) {
  const programs = usePrograms()
  const navigate = useNavigate()
  const { sheet, lookup } = useSheet(phase)
  const [name, setName] = useState(phase.name)
  const [type, setType] = useState(phase.periodization_type)
  const [target, setTarget] = useState(program.id)

  const destroy = async () => {
    const logs = phase.weeks.flatMap((w) => w.sessions).reduce((n, s) => n + (lookup.logsBySession.get(s.id)?.length ?? 0), 0)
    const ok = await ask({
      title: `Supprimer ${phase.name} ?`,
      body: logs ? `${plural(logs, 'séance')} de ton historique partiront avec. C'est définitif.` : "C'est définitif.",
      action: 'Supprimer le cycle',
    })
    if (!ok) return
    deletePhase(phase.id)
    onClose()
  }

  return (
    <Modal
      title="Options du cycle"
      onClose={onClose}
      footer={
        <>
          <Button variant="danger" className="mr-auto" onClick={destroy}>Supprimer</Button>
          <Button
            variant="primary" disabled={!name.trim()}
            onClick={() => {
              updatePhase(phase.id, { name: name.trim(), periodization_type: type })
              onClose()
            }}
          >
            Enregistrer
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Input label="Nom" value={name} onChange={(e) => setName(e.target.value)} />
        <Select label="Périodisation" value={type} options={TYPES} onChange={(e) => setType(e.target.value as PeriodizationType)} />
        <Button onClick={() => navigate(`/programs/${program.id}/bilan/${phase.id}`)}>Voir le bilan du cycle</Button>
        <div className="flex items-end gap-2">
          <div className="flex-1">
            <Select label="Copier ce cycle dans" value={target} onChange={(e) => setTarget(e.target.value)} options={programs.map((p) => ({ value: p.id, label: p.name }))} />
          </div>
          <Button
            onClick={() => {
              const to = programs.find((p) => p.id === target)
              if (!sheet || !to) return
              const id = copyCycle(sheet, to, to.id === program.id ? `${phase.name} (copie)` : phase.name, null)
              onClose()
              if (to.id === program.id) onOpen(id)
              else navigate(`/programs/${to.id}?cycle=${id}`)
            }}
          >
            Copier
          </Button>
        </div>
      </div>
    </Modal>
  )
}

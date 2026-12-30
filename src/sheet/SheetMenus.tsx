import { useState, type ReactNode } from 'react'
import { ExercisePicker } from '../components/ExercisePicker'
import { BackIcon, ForwardIcon } from '../components/icons'
import { Button, Checkbox, Input, Modal, NumberField, Segmented, Select, ask } from '../components/ui'
import { plural } from '../lib/format'
import { optionsOf } from '../lib/options'
import {
  addSlot, addWeek, deleteCell, deleteRow, deleteSlot, deleteWeek, duplicateSession, duplicateSlot, moveRow, moveSlot, moveWeek,
  replaceExercise, setDeload, updateBlock, updateRow, updateSlot,
} from '../store/actions'
import { useLookup } from '../store/hooks'
import { DAYS_OF_WEEK, type SessionBlock } from '../types/program'
import type { Evaluator } from './evaluate'
import { OptionsForm } from './OptionsForm'
import type { Sheet, SheetRow, SheetSlot } from './model'

function Item({ children, ...props }: { children: ReactNode; onClick: () => void; disabled?: boolean; className?: string }) {
  return (
    <button type="button" {...props} className={`flex min-h-12 w-full items-center rounded-md px-3 text-left hover:bg-raised disabled:opacity-40 ${props.className ?? ''}`}>
      {children}
    </button>
  )
}

// Previent quand une suppression emporte des series deja enregistrees.
function useDoneCount() {
  const { doneByBlock } = useLookup()
  return (blocks: (SessionBlock | null)[]) => blocks.reduce((n, b) => n + (b ? (doneByBlock.get(b.id)?.length ?? 0) : 0), 0)
}
const lossText = (sets: number) =>
  sets
    ? `${plural(sets, 'série')} de ton historique ${sets > 1 ? 'partiront' : 'partira'} avec. C'est définitif.`
    : "Aucune perf enregistrée ne sera perdue."

export function RowMenu({ sheet, row, slot, onClose }: { sheet: Sheet; row: SheetRow; slot: SheetSlot; onClose: () => void }) {
  const lookup = useLookup()
  const doneCount = useDoneCount()
  const [replacing, setReplacing] = useState(false)
  const [options, setOptions] = useState(false)
  const name = lookup.exercises.get(row.exerciseId)?.name ?? 'Exercice'
  const at = slot.rows.indexOf(row)
  const used = doneCount(row.cells)

  if (replacing) {
    return <ExercisePicker title={`Remplacer ${name}`} onClose={onClose} onPick={(e) => replaceExercise(row, e)} />
  }
  if (options) return <OptionsForm row={row} onClose={onClose} />
  const others = optionsOf(row.cells.findLast((c) => c != null)!).map((a) => lookup.exercises.get(a.exercise_id)?.name ?? 'Exercice')
  return (
    <Modal title={name} onClose={onClose}>
      <Item onClick={() => setOptions(true)}>
        <span>
          Options d'exercice
          <span className="block text-sm text-dim">{others.length ? others.join(', ') : 'Une autre version selon la salle ou la machine libre.'}</span>
        </span>
      </Item>
      <Item onClick={() => setReplacing(true)}>
        <span>
          Remplacer l'exercice
          {used > 0 && <span className="block text-sm text-dim">Les semaines déjà faites gardent {name}.</span>}
        </span>
      </Item>
      <Item disabled={at === 0} onClick={() => { moveRow(slot, row, -1); onClose() }}>Monter</Item>
      <Item disabled={at === slot.rows.length - 1} onClick={() => { moveRow(slot, row, 1); onClose() }}>Descendre</Item>
      <Item
        className="text-bad"
        onClick={async () => {
          const weeks = plural(sheet.weeks.length, 'semaine')
          if (await ask({ title: `Retirer ${name} ?`, body: `La ligne disparaît des ${weeks} du cycle. ${lossText(used)}`, action: 'Retirer' })) {
            deleteRow(row)
            onClose()
          }
        }}
      >
        Retirer du cycle
      </Item>
    </Modal>
  )
}

export function SlotForm({ sheet, slot, onClose }: { sheet: Sheet; slot: SheetSlot | null; onClose: () => void }) {
  const doneCount = useDoneCount()
  const [name, setName] = useState(slot?.name ?? '')
  const [day, setDay] = useState(String(slot?.dayOfWeek ?? ''))
  const at = slot ? sheet.slots.indexOf(slot) : -1

  const save = () => {
    const dayOfWeek = day ? Number(day) : null
    if (slot) updateSlot(slot, { name: name.trim(), day_of_week: dayOfWeek })
    else addSlot(sheet, name.trim(), dayOfWeek)
    onClose()
  }
  return (
    <Modal
      title={slot ? 'Modifier la séance' : 'Nouvelle séance'}
      onClose={onClose}
      footer={<Button variant="primary" disabled={!name.trim()} onClick={save}>{slot ? 'Enregistrer' : 'Ajouter'}</Button>}
    >
      <div className="flex flex-col gap-4">
        <Input label="Nom" autoFocus={!slot} value={name} onChange={(e) => setName(e.target.value)} placeholder="Push, Jambes, Haut du corps…" />
        <Select
          label="Jour (facultatif)" value={day} onChange={(e) => setDay(e.target.value)}
          options={[{ value: '', label: 'Aucun jour fixe' }, ...DAYS_OF_WEEK.map((d, i) => ({ value: String(i + 1), label: d }))]}
        />
      </div>
      {slot && (
        <div className="-mx-3 mt-4">
          <Item disabled={at === 0} onClick={() => { moveSlot(sheet, slot, -1); onClose() }}>Placer avant la séance précédente</Item>
          <Item disabled={at === sheet.slots.length - 1} onClick={() => { moveSlot(sheet, slot, 1); onClose() }}>Placer après la séance suivante</Item>
          <Item onClick={() => { duplicateSlot(sheet, slot, `${slot.name} 2`); onClose() }}>Dupliquer la séance</Item>
          <Item
            className="text-bad"
            onClick={async () => {
              const sets = doneCount(slot.rows.flatMap((r) => r.cells))
              if (await ask({ title: `Supprimer ${slot.name} ?`, body: `Elle disparaît de toutes les semaines du cycle. ${lossText(sets)}`, action: 'Supprimer la séance' })) {
                deleteSlot(slot)
                onClose()
              }
            }}
          >
            Supprimer la séance
          </Item>
        </div>
      )}
    </Modal>
  )
}

// Une seance dans une semaine precise, pas sur tout le cycle.
export function SessionMenu({ sheet, evaluator, slot, week, onCopied, onClose }: {
  sheet: Sheet; evaluator: Evaluator; slot: SheetSlot; week: number; onCopied: () => void; onClose: () => void
}) {
  const doneCount = useDoneCount()
  const blocks = slot.rows.flatMap((r) => r.cells[week] ?? [])
  const done = doneCount(slot.rows.map((r) => r.cells[week + 1] ?? null)) > 0
  const linked = slot.rows.some((r) => !r.cells[week]?.no_sets_mode && (['sets', 'reps', 'kg'] as const).some((f) => evaluator.cell(r.key, week, f).refs.length > 0))
  const next = `semaine ${week + 2}`
  const copy = (exact: boolean) => {
    duplicateSession(sheet, slot, week, evaluator, exact)
    onClose()
    onCopied()
  }
  return (
    <Modal title={`${slot.name}, semaine ${week + 1}`} onClose={onClose}>
      <div className="-mx-3">
        <Item disabled={done || !blocks.length} onClick={() => copy(true)}>
          <span>Dupliquer en {next}<span className="block text-sm text-dim">Mêmes exercices, séries, reps et charges.</span></span>
        </Item>
        {linked && (
          <Item disabled={done} onClick={() => copy(false)}>
            <span>Dupliquer en {next} avec la progression<span className="block text-sm text-dim">Recopie les formules : +2,5 ajoute encore 2,5 kg.</span></span>
          </Item>
        )}
      </div>
      <p className="mt-2 text-[13px] leading-relaxed text-dim">
        {!blocks.length ? "Cette séance n'a pas encore d'exercice."
          : done ? `La séance de la ${next} est déjà faite, elle ne peut pas être remplacée.`
            : !sheet.weeks[week + 1] ? `La ${next} sera créée avec cette séance.`
              : slot.sessions[week + 1] ? `Remplace ce qui est prévu pour ces exercices en ${next}. Les autres exercices de la séance y restent.`
                : `La séance sera ajoutée à la ${next}.`}
      </p>
    </Modal>
  )
}

export function WeekMenu({ sheet, week, onMove, onClose }: {
  sheet: Sheet; week: number; onMove: (to: number) => void; onClose: () => void
}) {
  const doneCount = useDoneCount()
  if (week < 0) {
    return (
      <Modal title={`Ajouter la semaine ${sheet.weeks.length + 1}`} onClose={onClose}>
        <Item onClick={() => { addWeek(sheet, false); onClose() }}>
          <span>Semaine normale<span className="block text-sm text-dim">Reprend la dernière semaine et ses formules.</span></span>
        </Item>
        <Item onClick={() => { addWeek(sheet, true); onClose() }}>
          <span>Décharge<span className="block text-sm text-dim">Mêmes séances à 80 % de la dernière charge.</span></span>
        </Item>
      </Modal>
    )
  }
  const { is_deload } = sheet.weeks[week]
  // La fenetre reste ouverte sur la semaine deplacee, pour l'emmener plus loin.
  const move = (to: number) => {
    moveWeek(sheet, week, to)
    onMove(to)
  }
  return (
    <Modal title={`Semaine ${week + 1} sur ${sheet.weeks.length}`} onClose={onClose}>
      {sheet.weeks.length > 1 && (
        <div className="mb-2">
          <div className="grid grid-cols-2 gap-2">
            <Button disabled={week === 0} onClick={() => move(week - 1)}><BackIcon size={18} /> Vers la gauche</Button>
            <Button disabled={week === sheet.weeks.length - 1} onClick={() => move(week + 1)}>Vers la droite <ForwardIcon size={18} /></Button>
          </div>
          <p className="mt-2 text-[13px] leading-relaxed text-dim">Ses séances et ses perfs la suivent. Les formules comme +2,5 partent de la nouvelle semaine précédente.</p>
        </div>
      )}
      <Item onClick={() => { setDeload(sheet.weeks[week], !is_deload); onClose() }}>
        <span>
          {is_deload ? 'Repasser en semaine normale' : 'Marquer comme décharge'}
          <span className="block text-sm text-dim">
            {is_deload ? 'Elle comptera à nouveau dans les progressions.' : 'Les progressions des semaines suivantes la sauteront. Ses charges ne changent pas.'}
          </span>
        </span>
      </Item>
      <Item
        className="text-bad"
        onClick={async () => {
          const sets = doneCount(sheet.rows.map((r) => r.cells[week]))
          if (await ask({ title: `Supprimer la semaine ${week + 1} ?`, body: lossText(sets), action: 'Supprimer la semaine' })) {
            deleteWeek(sheet, week)
            onClose()
          }
        }}
      >
        Supprimer la semaine
      </Item>
    </Modal>
  )
}

export function CellDetails({ row, week, onClose }: { row: SheetRow; week: number; onClose: () => void }) {
  const lookup = useLookup()
  const doneCount = useDoneCount()
  const block = row.cells[week]!
  const first = block.set_intensity?.find((i) => i) ?? null
  const [rest, setRest] = useState(block.rest_seconds)
  const [cardio, setCardio] = useState(block.no_sets_mode)
  const [minutes, setMinutes] = useState(block.duration_minutes)
  const [type, setType] = useState<'none' | 'rpe' | 'rir'>(first?.type ?? 'none')
  const [level, setLevel] = useState<number | null>(first?.value ?? 8)
  const [everywhere, setEverywhere] = useState(true)
  const name = lookup.exercises.get(block.exercise_id)?.name ?? 'Exercice'

  const save = () => {
    const intensityChanged = (first?.type ?? 'none') !== type || (type !== 'none' && first?.value !== level)
    const patch: Partial<SessionBlock> = {
      rest_seconds: rest, no_sets_mode: cardio, duration_minutes: cardio ? minutes : null,
      // Une cible differente par serie (v1) n'est ecrasee que si on la change ici.
      ...(intensityChanged
        ? { set_intensity: type === 'none' || level == null ? null : Array.from({ length: 30 }, () => ({ type, value: level })) }
        : {}),
    }
    if (everywhere) updateRow(row, patch)
    else updateBlock(block.id, patch)
    onClose()
  }

  return (
    <Modal
      title={`${name}, S${week + 1}`}
      onClose={onClose}
      footer={
        <>
          <Button
            variant="danger" className="mr-auto"
            onClick={async () => {
              if (await ask({ title: `Retirer ${name} de la semaine ${week + 1} ?`, body: `Les autres semaines ne changent pas. ${lossText(doneCount([block]))}`, action: 'Retirer' })) {
                deleteCell(block)
                onClose()
              }
            }}
          >
            Retirer de S{week + 1}
          </Button>
          <Button variant="primary" onClick={save}>Enregistrer</Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Checkbox label="Sans séries : cardio ou durée libre" checked={cardio} onChange={setCardio} />
        {cardio ? (
          <NumberField label="Durée" unit="min" value={minutes} onChange={setMinutes} />
        ) : (
          <div className="flex flex-col gap-2">
            <span className="text-sm text-dim">Effort visé</span>
            <div className="flex items-end gap-3">
              <Segmented label="Effort visé" value={type} onChange={setType} options={[{ value: 'none', label: 'Aucun' }, { value: 'rpe', label: 'RPE' }, { value: 'rir', label: 'RIR' }]} />
              {type !== 'none' && <div className="w-24"><NumberField label={type.toUpperCase()} value={level} onChange={setLevel} /></div>}
            </div>
          </div>
        )}
        <NumberField label="Repos entre les séries" unit="secondes" value={rest} onChange={setRest} />
        <Checkbox label="Appliquer à toutes les semaines du cycle" checked={everywhere} onChange={setEverywhere} />
      </div>
    </Modal>
  )
}

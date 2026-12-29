import { useState, type KeyboardEvent, type RefObject } from 'react'
import { CheckIcon, CloseIcon, HelpIcon, UndoIcon } from '../components/icons'
import { Button, GymLabel, IconButton, Modal, Select } from '../components/ui'
import { fmt, parseNum } from '../lib/format'
import { useStore } from '../store/hooks'
import { undo } from '../store/store'
import type { Gym } from '../types/exercise'
import type { PlanField } from '../types/program'

const NAMES: Record<PlanField, string> = { sets: 'séries', reps: 'reps', kg: 'kg' }

export function FormulaBar({ inputRef, ...props }: {
  inputRef: RefObject<HTMLInputElement | null>
  cell: { line: number; week: number; field: PlanField; name: string } | null
  source: string | null
  draft: string | null
  error: string | null
  value: number | null
  converted: { gym: Gym; kg: number } | null
  hasNext: boolean
  cardio: boolean
  gyms: Gym[]
  viewGym: string
  onViewGym: (id: string) => void
  onIdleKey: (e: KeyboardEvent<HTMLInputElement>) => void
  onDraft: (v: string) => void
  onCommit: (dir: 'down' | 'right' | 'left' | null) => void
  onCancel: () => void
  onProgress: (formula: string) => void
  onCopyRight: () => void
  onRule: () => void
  onDetails: () => void
}) {
  const { cell, draft, source, error } = props
  const { canUndo } = useStore()
  const [help, setHelp] = useState(false)
  const [steps, setSteps] = useState<Record<PlanField, string>>({ kg: '2,5', reps: '1', sets: '1' })
  const step = steps[cell?.field ?? 'kg']
  const editable = source != null && !props.cardio
  const n = parseNum(step)
  const isFormula = (draft ?? source ?? '').startsWith('=')

  return (
    <div className="flex flex-col gap-2 border-b border-line px-2 py-2 md:px-4">
      <div className="flex items-center gap-1.5">
        <span className="hidden w-32 shrink-0 text-sm text-dim md:block">
          {cell ? `S${cell.week + 1}, L${cell.line}, ${NAMES[cell.field]}` : 'Aucune cellule'}
        </span>
        <input
          ref={inputRef}
          aria-label="Contenu de la cellule"
          className={`field min-w-0 flex-1 ${cell ? '' : props.gyms.length ? 'max-md:hidden' : ''}`}
          disabled={!cell}
          readOnly={!editable}
          placeholder={cell ? (props.cardio ? 'Durée : ouvre les détails' : 'Vide') : 'Aucune cellule'}
          value={draft ?? source ?? ''}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          onChange={(e) => props.onDraft(e.target.value)}
          onKeyDown={(e) => {
            if (draft == null) props.onIdleKey(e)
            else if (e.key === 'Enter') props.onCommit('down')
            else if (e.key === 'Tab') {
              e.preventDefault()
              props.onCommit(e.shiftKey ? 'left' : 'right')
            } else if (e.key === 'Escape') props.onCancel()
          }}
        />
        {draft != null ? (
          <>
            <IconButton key="Annuler la saisie" label="Annuler la saisie" onMouseDown={(e) => e.preventDefault()} onClick={props.onCancel}><CloseIcon /></IconButton>
            <IconButton key="Valider la cellule" label="Valider la cellule" className="bg-accent text-white hover:bg-accent-hi" onMouseDown={(e) => e.preventDefault()} onClick={() => props.onCommit(null)}><CheckIcon /></IconButton>
          </>
        ) : (
          <>
            <IconButton key="Annuler la dernière modification" label="Annuler la dernière modification" disabled={!canUndo} onClick={undo}><UndoIcon /></IconButton>
            <IconButton key="Aide sur les formules" label="Aide sur les formules" onClick={() => setHelp(true)}><HelpIcon /></IconButton>
          </>
        )}
        {props.gyms.length > 0 && (
          <Select
            aria-label="Afficher les charges pour"
            className={`md:w-60! md:shrink-0 ${cell ? 'max-md:hidden' : 'max-md:flex-1'}`}
            value={props.viewGym}
            onChange={(e) => props.onViewGym(e.target.value)}
            options={[{ value: '', label: 'Charges du programme' }, ...props.gyms.map((g) => ({ value: g.id, label: `Charges à ${g.name}` }))]}
          />
        )}
      </div>

      <div className="flex min-h-9 items-center gap-2 no-bar overflow-x-auto text-sm whitespace-nowrap">
        {error ? (
          <p role="alert" className="text-bad">{error}</p>
        ) : cell && editable ? (
          <>
            {draft == null && (isFormula || props.converted) && (
              <span className="text-dim">
                {isFormula && <>= <strong className="text-ink">{fmt(props.value)}</strong></>}
                {props.converted && (
                  <span className="ml-2 inline-flex items-center gap-1.5">
                    <GymLabel gym={props.converted.gym} /> <strong className="text-ink">{fmt(props.converted.kg)} kg</strong>
                  </span>
                )}
              </span>
            )}
            <Button size="sm" onClick={props.onRule}>Progression…</Button>
            {props.hasNext && (
              <>
                <span className="text-dim">Semaines suivantes :</span>
                <span className="inline-flex h-9 shrink-0 items-center rounded-md bg-raised pl-3">
                  +
                  <input
                    aria-label="Progression par semaine" inputMode="decimal" value={step} onChange={(e) => setSteps({ ...steps, [cell.field]: e.target.value })}
                    className="h-9 w-11 bg-transparent text-center text-base font-semibold outline-none"
                  />
                  <button type="button" disabled={n == null} className="h-9 border-l border-line px-3 hover:bg-line disabled:opacity-40" onClick={() => props.onProgress(`=prec+${fmt(n)}`)}>
                    {NAMES[cell.field]}
                  </button>
                  {cell.field === 'kg' && (
                    <button type="button" disabled={n == null} className="h-9 rounded-r-md border-l border-line px-3 hover:bg-line disabled:opacity-40" onClick={() => props.onProgress(`=prec+${fmt(n)}%`)}>%</button>
                  )}
                </span>
                {cell.field === 'kg' && (
                  <Button size="sm" disabled={n == null} onClick={() => props.onProgress(`=SI(réussi; réel+${fmt(n)}; réel)`)}>
                    + {fmt(n)} si réussi
                  </Button>
                )}
                <Button size="sm" onClick={props.onCopyRight}>Recopier</Button>
              </>
            )}
            <Button size="sm" onClick={props.onDetails}>Repos, RPE…</Button>
          </>
        ) : (
          <p className="whitespace-normal text-dim">
            {cell ? cell.name : 'Touche une cellule, puis écris un nombre ou une progression comme +2,5.'}
            {props.cardio && <Button size="sm" className="ml-2" onClick={props.onDetails}>Détails</Button>}
          </p>
        )}
      </div>
      {help && <FormulaHelp onClose={() => setHelp(false)} />}
    </div>
  )
}

const EXAMPLES: [string, string][] = [
  ['+2,5', '2,5 de plus que la semaine précédente'],
  ['+5%', '5 % de plus que la semaine précédente'],
  ['=réel+2,5', '2,5 de plus que ce que tu as vraiment fait'],
  ['=SI(réussi; réel+2,5; réel)', 'Augmente seulement si toutes les séries sont réussies'],
  ['=SI(rreps>=12; réel+2,5; réel)', 'Augmente quand chaque série atteint 12 reps'],
  ['=SI(ET(réussi; rpe<=8); réel+2,5; réel)', 'Augmente si tout est réussi à RPE 8 ou moins'],
  ['=prec2+5', '5 de plus que deux semaines avant, décharges sautées'],
  ['=S-1', 'La colonne juste avant, décharge comprise'],
  ['=L3*90%', '90 % de la ligne 3, même semaine (back-off, autre séance)'],
  ['=precL3.réel', 'Ce que tu as fait sur la ligne 3 la semaine précédente'],
  ['=prec.kg1', 'La charge de la première série seulement'],
  ['=S1*1,1', 'La semaine 1 plus 10 %'],
  ['=dern+2,5', "2,5 de plus que la dernière fois que l'exo apparaît, même dans une autre séance"],
  ['=75%*PR', '75 % de ton record sur cet exercice'],
  ['100/90/90', 'Une charge différente par série. Une formule qui en part garde les écarts'],
]

function FormulaHelp({ onClose }: { onClose: () => void }) {
  return (
    <Modal title="Écrire une progression" onClose={onClose}>
      <dl className="flex flex-col divide-y divide-line">
        {EXAMPLES.map(([code, text]) => (
          <div key={code} className="py-2.5">
            <dt className="font-semibold">{code}</dt>
            <dd className="text-sm text-dim">{text}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-3 flex flex-col gap-2 text-sm leading-relaxed text-dim">
        <p>« prec » saute les décharges : la semaine d'après repart de ta dernière semaine normale.</p>
        <p>Tant qu'une séance n'est pas faite, « réel » suppose l'objectif atteint. Les semaines suivantes se recalculent dès que tu enregistres tes séries.</p>
        <p>Pendant la saisie d'une formule, touche une cellule pour insérer sa référence. S-1 suit quand tu recopies la formule, S1 vise toujours la semaine 1. Fonctions : SI, ET, OU, MAX, MIN, MOYENNE, ARRONDI.</p>
      </div>
    </Modal>
  )
}

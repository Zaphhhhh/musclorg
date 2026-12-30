import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { CheckIcon, MoreIcon, NoteIcon, PlusIcon, SwapIcon } from '../components/icons'
import { Button, Empty, Plate } from '../components/ui'
import { fmt, fmtDate } from '../lib/format'
import { toGym } from '../lib/gyms'
import { exerciseIn, optionsOf } from '../lib/options'
import { addRow, copyField, fillCell, fillRight, updateBlock } from '../store/actions'
import { useGyms } from '../store/hooks'
import { undo } from '../store/store'
import { DAYS_OF_WEEK, type PhaseWithWeeks, type PlanField, type SessionBlock } from '../types/program'
import { ExercisePicker } from '../components/ExercisePicker'
import { cellSource, parseCell } from './edit'
import { FormulaBar } from './FormulaBar'
import { LogForm } from './LogForm'
import { optionSets, sessionsAhead } from './optionLoad'
import { ProgressionForm } from './ProgressionForm'
import { CellDetails, RowMenu, SessionMenu, SlotForm, WeekMenu } from './SheetMenus'
import type { SheetRow, SheetSlot } from './model'
import { joinReps, shortReps } from './summary'
import { useSheet } from './useSheet'

const FIELDS: PlanField[] = ['sets', 'reps', 'kg']

export interface Selection { row: string; week: number; field: PlanField }

type MenuState =
  | { type: 'row'; row: SheetRow; slot: SheetSlot }
  | { type: 'slot'; slot: SheetSlot | null }
  | { type: 'week'; week: number }
  | { type: 'session'; slot: SheetSlot; week: number }
  | { type: 'add'; slot: SheetSlot }
  | { type: 'details'; row: SheetRow; week: number }
  | { type: 'log'; slot: SheetSlot; week: number; row: string | null }
  | { type: 'progression'; row: SheetRow; week: number; field: PlanField }

const optionCount = (row: SheetRow) => optionsOf(row.cells.findLast((c) => c != null)!).length

export function SheetGrid({ phase, currentWeekId }: { phase: PhaseWithWeeks; currentWeekId?: string }) {
  const { sheet, evaluator, lookup } = useSheet(phase)
  const gyms = useGyms()
  const navigate = useNavigate()
  const [viewGym, setViewGym] = useState('')
  const [selection, setSelection] = useState<Selection | null>(null)
  const [draft, setDraft] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [menu, setMenu] = useState<MenuState | null>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)

  // Un nouvel objet a chaque demande : place le curseur des que la valeur est
  // a l'ecran, avant la prochaine frappe. caret null = tout selectionner.
  const [focus, setFocus] = useState<{ caret: number | null } | null>(null)
  useLayoutEffect(() => {
    const el = input.current
    if (!focus || !el) return
    el.focus({ preventScroll: true })
    if (focus.caret == null) el.select()
    else el.setSelectionRange(focus.caret, focus.caret)
  }, [focus])

  // A l'ouverture, amene la semaine en cours a cote de la colonne des noms.
  const currentWeek = phase.weeks.findIndex((w) => w.id === currentWeekId)
  const showWeek = (week: number) => {
    const box = scroller.current
    const head = box?.querySelector<HTMLElement>(`[data-week="${week}"]`)
    const names = box?.querySelector<HTMLElement>('.name-col')
    if (box && head && names) box.scrollLeft = head.offsetLeft - names.offsetWidth
  }
  useEffect(() => {
    if (currentWeek > 0) showWeek(currentWeek)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- seulement a l'ouverture
  }, [])

  const selectedRow = sheet?.rows.find((r) => r.key === selection?.row)
  const selectedBlock = selection ? (selectedRow?.cells[selection.week] ?? null) : null

  // Cellules lues par la formule selectionnee, pour les entourer.
  const sources = useMemo(() => {
    if (!selection || !evaluator) return new Set<string>()
    return new Set(
      evaluator.cell(selection.row, selection.week, selection.field).refs.map((r) => `${r.row}|${r.week}|${r.metric}`)
    )
  }, [selection, evaluator])

  if (!sheet || !evaluator) return null

  const select = (next: Selection | null) => {
    setSelection(next)
    setDraft(null)
    setError(null)
  }

  const commit = (raw: string | null = draft): boolean => {
    if (raw == null || !selection || !selectedBlock) return true
    try {
      const patch = parseCell(sheet, selectedBlock, selection.field, raw)
      if (Object.keys(patch).length) updateBlock(selectedBlock.id, patch)
      setDraft(null)
      setError(null)
      return true
    } catch (e) {
      setError((e as Error).message)
      return false
    }
  }

  const move = (rows: number, cols: number) => {
    if (!selection) return
    const width = sheet.weeks.length * 3
    const at = sheet.rows.findIndex((r) => r.key === selection.row)
    const col = Math.min(width - 1, Math.max(0, selection.week * 3 + FIELDS.indexOf(selection.field) + cols))
    const row = sheet.rows[Math.min(sheet.rows.length - 1, Math.max(0, at + rows))]
    select({ row: row.key, week: Math.floor(col / 3), field: FIELDS[col % 3] })
    requestAnimationFrame(() =>
      scroller.current?.querySelector('.selected')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    )
    focusBar()
  }

  // Sur ordinateur la barre garde le focus : on tape directement, accents et
  // copier-coller compris. Sur telephone ca ouvrirait le clavier a chaque appui.
  const focusBar = () => {
    if (window.matchMedia('(pointer: fine)').matches) setFocus({ caret: null })
  }

  const startEdit = () => {
    if (!selection || !selectedBlock) return
    const source = cellSource(sheet, selectedBlock, selection.field)
    setDraft(source)
    setError(null)
    setFocus({ caret: source.length })
  }

  // Touches recues par la barre tant qu'aucune saisie n'est en cours.
  const onIdleKey = (e: KeyboardEvent) => {
    const steps: Record<string, [number, number]> = {
      ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1], Enter: [1, 0], Tab: [0, e.shiftKey ? -1 : 1],
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') undo()
    else if (e.ctrlKey || e.metaKey || e.altKey) return
    else if (steps[e.key]) move(...steps[e.key])
    else if (e.key === 'F2') startEdit()
    else if (e.key === 'Escape') {
      select(null)
      input.current?.blur()
    } else if ((e.key === 'Delete' || e.key === 'Backspace') && selection?.field === 'kg') commit('')
    else return
    e.preventDefault()
  }

  const onCell = (row: SheetRow, week: number, field: PlanField) => {
    // Pendant l'ecriture d'une formule, toucher une cellule insere sa reference.
    const el = input.current
    if (draft != null && selection && /^[=+\-x×*]/.test(draft.trim()) && el) {
      const caret = el.selectionStart ?? draft.length
      if (/[=+\-*/(;<>]\s*$/.test(draft.slice(0, caret))) {
        const sameWeek = week === selection.week
        const sameRow = row.key === selection.row
        const suffix = field === selection.field ? '' : `.${{ sets: 'series', reps: 'reps', kg: 'kg' }[field]}`
        // Une reference relative (S-1) suit quand on recopie la formule. La
        // semaine 1 sert plutot de point de depart fixe.
        const back = selection.week - week
        const at = sameWeek ? '' : back === 1 || (back > 1 && week > 0) ? `S-${back}` : `S${week + 1}`
        const ref = `${at}${sameRow && !sameWeek ? '' : `L${row.line}`}${suffix}`
        const text = draft.slice(0, caret) + ref + draft.slice(caret)
        setDraft(text)
        setFocus({ caret: caret + ref.length })
        return
      }
    }
    // Deuxieme appui sur la meme cellule : on l'ouvre.
    if (selection?.row === row.key && selection.week === week && selection.field === field) return startEdit()
    if (!commit()) return input.current?.focus()
    select({ row: row.key, week, field })
    focusBar()
  }

  // Ecrit la meme formule dans toutes les semaines suivantes.
  const progress = (formula: string) => {
    if (!selection || !selectedRow || !commit()) return
    const { field, week } = selection
    try {
      fillRight(sheet, selectedRow, week, (b) => parseCell(sheet, b, field, formula))
    } catch (e) {
      setError((e as Error).message)
    }
    focusBar()
  }
  const copyRight = () => {
    if (!selection || !selectedRow || !commit()) return
    const source = selectedBlock && { ...selectedBlock }
    if (source) fillRight(sheet, selectedRow, selection.week, (b) => copyField(source, selection.field, b))
    focusBar()
  }

  const result = selection ? evaluator.cell(selection.row, selection.week, selection.field) : null
  const viewedGym = gyms.find((g) => g.id === viewGym) ?? null
  const viewedVariant = viewedGym && selectedBlock ? lookup.variantOf(selectedBlock.exercise_id, viewedGym.id) : null

  return (
    <>
      <FormulaBar
        inputRef={input}
        cell={selection && selectedRow ? { line: selectedRow.line, week: selection.week, field: selection.field, name: lookup.exercises.get(selectedBlock?.exercise_id ?? selectedRow.exerciseId)?.name ?? '' } : null}
        source={selectedBlock && selection ? cellSource(sheet, selectedBlock, selection.field) : null}
        draft={draft}
        error={error ?? result?.error ?? null}
        value={result?.value ?? null}
        converted={viewedGym && selectedBlock && exerciseIn(selectedBlock, viewedGym.id) === selectedBlock.exercise_id && selection?.field === 'kg' && result?.value != null ? { gym: viewedGym, kg: toGym(result.value, viewedVariant)! } : null}
        hasNext={!!selection && selection.week < sheet.weeks.length - 1}
        cardio={selectedBlock?.no_sets_mode ?? false}
        gyms={gyms}
        viewGym={viewGym}
        onViewGym={setViewGym}
        onIdleKey={onIdleKey}
        onDraft={(v) => {
          setDraft(v)
          setError(null)
        }}
        onCommit={(dir) => {
          if (!commit()) return
          if (dir === 'down') move(1, 0)
          if (dir === 'right') move(0, 1)
          if (dir === 'left') move(0, -1)
          if (!dir) focusBar()
        }}
        onCancel={() => {
          setDraft(null)
          setError(null)
          focusBar()
        }}
        onProgress={progress}
        onCopyRight={copyRight}
        onRule={() => selection && selectedRow && commit() && setMenu({ type: 'progression', row: selectedRow, week: selection.week, field: selection.field })}
        onDetails={() => selection && selectedRow && commit() && setMenu({ type: 'details', row: selectedRow, week: selection.week })}
      />

      <div
        ref={scroller}
        tabIndex={0}
        role="group"
        aria-label={`Tableur du cycle ${phase.name}`}
        onKeyDown={(e) => {
          if (e.target !== e.currentTarget || !e.key.startsWith('Arrow') || !sheet.rows.length) return
          e.preventDefault()
          select(selection ?? { row: sheet.rows[0].key, week: Math.max(0, currentWeek), field: 'sets' })
          focusBar()
        }}
        className="relative min-h-0 flex-1 overflow-auto overscroll-contain outline-none"
      >
        <table className="grid-sheet">
          <thead>
            <tr>
              <th className="name-col pl-3! text-sm text-dim">Exercice</th>
              {sheet.weeks.map((week, w) => (
                <th key={week.id} colSpan={4} data-week={w} className={`week-start ${w === currentWeek ? 'now' : ''}`}>
                  <button type="button" className="flex h-10 w-full items-center justify-center gap-2 hover:bg-raised" onClick={() => commit() && setMenu({ type: 'week', week: w })}>
                    <span className="wide text-[15px] font-bold">S{w + 1}</span>
                    {week.is_deload && <span className="text-xs text-link">décharge</span>}
                  </button>
                </th>
              ))}
              <th rowSpan={2} className="week-start">
                <button type="button" className="flex h-16 items-center gap-1.5 px-4 text-sm whitespace-nowrap text-dim hover:text-ink" onClick={() => setMenu({ type: 'week', week: -1 })}>
                  <PlusIcon size={16} /> Semaine
                </button>
              </th>
            </tr>
            <tr>
              <th className="name-col" />
              {sheet.weeks.map((week) => (
                <HeadCells key={week.id} />
              ))}
            </tr>
          </thead>
          {sheet.slots.map(renderSlot)}
        </table>

        <div className="sticky left-0 w-[min(100%,100vw)] p-4">
          {sheet.weeks.length === 0 ? (
            <Empty title="Ce cycle n'a pas encore de semaine">
              <Button variant="primary" onClick={() => setMenu({ type: 'week', week: -1 })}>Ajouter une semaine</Button>
            </Empty>
          ) : sheet.slots.length === 0 ? (
            <Empty title="Ajoute ta première séance">
              <p>Elle sera créée sur les {sheet.weeks.length} semaines. Tu écris la semaine 1, puis une formule comme +2,5 remplit la suite.</p>
              <Button variant="primary" onClick={() => setMenu({ type: 'slot', slot: null })}>Ajouter une séance</Button>
            </Empty>
          ) : (
            <Button onClick={() => setMenu({ type: 'slot', slot: null })}><PlusIcon size={16} /> Ajouter une séance</Button>
          )}
        </div>
      </div>

      {menu?.type === 'row' && <RowMenu sheet={sheet} {...menu} onClose={() => setMenu(null)} />}
      {menu?.type === 'slot' && <SlotForm sheet={sheet} slot={menu.slot} onClose={() => setMenu(null)} />}
      {menu?.type === 'week' && (
        <WeekMenu
          sheet={sheet} week={menu.week} onClose={() => setMenu(null)}
          onMove={(week) => {
            select(null)
            setMenu({ type: 'week', week })
          }}
        />
      )}
      {menu?.type === 'session' && (
        <SessionMenu
          sheet={sheet} evaluator={evaluator} slot={menu.slot} week={menu.week} onClose={() => setMenu(null)}
          onCopied={() => {
            select(null)
            setTimeout(() => showWeek(menu.week + 1), 50)
          }}
        />
      )}
      {menu?.type === 'details' && <CellDetails row={menu.row} week={menu.week} onClose={() => setMenu(null)} />}
      {menu?.type === 'log' && (
        <LogForm sheet={sheet} evaluator={evaluator} lookup={lookup} slot={menu.slot} week={menu.week} focusRow={menu.row} onClose={() => setMenu(null)} />
      )}
      {menu?.type === 'progression' && (
        <ProgressionForm sheet={sheet} lookup={lookup} {...menu} onClose={() => setMenu(null)} />
      )}
      {menu?.type === 'add' && (
        <ExercisePicker
          title={`Ajouter à ${menu.slot.name}`}
          onClose={() => setMenu(null)}
          onPick={(exercise) => {
            const key = addRow(sheet, menu.slot, exercise)
            select({ row: key, week: 0, field: 'sets' })
            setTimeout(() => {
              scroller.current?.querySelector('.selected')?.scrollIntoView({ block: 'nearest' })
              focusBar()
            }, 50)
          }}
        />
      )}
    </>
  )

  function renderSlot(slot: SheetSlot) {
    return (
      <tbody key={slot.key}>
        <tr className="slot">
          <th scope="rowgroup" className="name-col">
            <button type="button" className="flex h-11 w-full items-center gap-2 px-3 text-left hover:text-link" onClick={() => setMenu({ type: 'slot', slot })}>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[15px] font-bold">{slot.name}</span>
                {slot.dayOfWeek && <span className="block text-xs text-dim">{DAYS_OF_WEEK[slot.dayOfWeek - 1]}</span>}
              </span>
              <MoreIcon size={16} />
            </button>
          </th>
          {slot.sessions.map((session, w) => {
            const log = session && lookup.logsBySession.get(session.id)?.find((l) => lookup.setsByLog.get(l.id)?.some((s) => s.completed))
            const gym = gyms.find((g) => g.id === log?.gym_id)
            return (
              <td key={w} colSpan={4} className="week-start text-center">
                {session && (
                <span className="flex items-center justify-center gap-1">
                {log ? (
                  <Link to={`/train/${session.id}?date=${log.performed_on}`} className="flex h-11 items-center justify-center gap-2 text-sm text-dim hover:text-ink">
                    {gym ? <Plate color={gym.color} size={12} /> : <span className="text-good"><CheckIcon size={16} /></span>}
                    {fmtDate(log.performed_on)}
                  </Link>
                ) : (
                  <span className="inline-flex items-center gap-1">
                  <button
                    type="button"
                    className={`h-8 rounded-sm px-3 text-sm ${phase.weeks[w].id === currentWeekId ? 'bg-accent font-semibold text-white hover:bg-accent-hi' : 'text-dim hover:text-ink'}`}
                    onClick={() => navigate(`/train/${session.id}`)}
                  >
                    S'entraîner
                  </button>
                  {slot.rows.some((r) => r.cells[w]) && (
                    <button
                      type="button" className="flex h-8 items-center gap-1 rounded-sm px-2 text-sm text-dim hover:text-ink" title="Noter une séance déjà faite"
                      onClick={() => commit() && setMenu({ type: 'log', slot, week: w, row: null })}
                    >
                      <NoteIcon size={16} /> Noter
                    </button>
                  )}
                  </span>
                )}
                <button
                  type="button" className="flex h-11 items-center px-2 text-dim hover:text-ink" aria-label={`Options de ${slot.name}, semaine ${w + 1}`} title="Dupliquer la séance"
                  onClick={() => commit() && setMenu({ type: 'session', slot, week: w })}
                >
                  <MoreIcon size={16} />
                </button>
                </span>
                )}
              </td>
            )
          })}
          <td className="week-start" />
        </tr>
        {slot.rows.map((row) => (
          <tr key={row.key}>
            <th scope="row" className="name-col">
              <button type="button" className="flex h-10 w-full items-center gap-1 px-1.5 text-left hover:text-link md:gap-2 md:px-3" onClick={() => setMenu({ type: 'row', row, slot })}>
                <span className="w-4 shrink-0 text-xs text-dim max-md:narrow md:w-5">
                  L{row.line}
                  {optionCount(row) > 0 && <span className="block md:hidden">+{optionCount(row)}<span className="sr-only"> options</span></span>}
                </span>
                {rowName(row)}
              </button>
            </th>
            {row.cells.map((block, w) => renderWeek(row, w, block))}
            <td className="week-start" />
          </tr>
        ))}
        <tr>
          <th className="name-col">
            <button type="button" className="flex h-10 w-full items-center gap-2 px-3 text-left text-sm text-dim hover:text-ink" onClick={() => setMenu({ type: 'add', slot })}>
              <PlusIcon size={16} /> Exercice
            </button>
          </th>
          <td colSpan={sheet!.weeks.length * 4 + 1} />
        </tr>
      </tbody>
    )
  }

  // L'exercice principal, puis ses options.
  function rowName(row: SheetRow) {
    const block = row.cells.findLast((c) => c != null)!
    const nameOf = (id: string) => (viewedGym && lookup.variantOf(id, viewedGym.id)?.name) || lookup.exercises.get(id)?.name || 'Exercice'
    const others = optionsOf(block).map((a) => nameOf(a.exercise_id))
    return (
      <span className="min-w-0 text-[13px] leading-[1.15] max-md:narrow md:text-sm" title={others.length ? `Options : ${others.join(', ')}` : undefined}>
        <span className={others.length ? 'line-clamp-2 md:line-clamp-1' : 'line-clamp-2'}>{nameOf(row.exerciseId)}</span>
        {others.length > 0 && <span className="hidden text-xs text-dim md:line-clamp-1">ou {others.join(', ')}</span>}
      </span>
    )
  }

  function renderWeek(row: SheetRow, week: number, block: SessionBlock | null) {
    const deload = sheet!.weeks[week].is_deload ? 'deload' : ''
    if (!block) {
      const possible = sheet!.slots.find((s) => s.key === row.slotKey)?.sessions[week]
      return (
        <td key={week} colSpan={4} className={`week-start text-center ${deload}`}>
          {possible && (
            <button type="button" className="h-10 w-full text-dim/50 hover:text-ink" aria-label={`Ajouter L${row.line} en semaine ${week + 1}`} onClick={() => fillCell(sheet!, row, week)}>
              +
            </button>
          )}
        </td>
      )
    }
    const variant = viewedGym ? lookup.variantOf(block.exercise_id, viewedGym.id) : null
    const done = lookup.doneByBlock.get(block.id)
    // La charge du programme vaut pour l'exercice principal, pas pour l'option de cette salle.
    const here = viewedGym ? exerciseIn(block, viewedGym.id) : block.exercise_id
    const otherHere = here !== block.exercise_id
    const ahead = otherHere ? sessionsAhead(sheet!, row, week, (id) => lookup.doneByBlock.has(id)) : null
    const optionKgs = (otherHere
      ? ahead != null
        ? optionSets({ sheet: sheet!, evaluator: evaluator!, lookup, row, week, exerciseId: here, date: '9999-12-31', ahead }).map((s) => toGym(s.kg, lookup.variantOf(here, viewedGym!.id)))
        : (done ?? []).filter((s) => s.exercise_id === here).map((s) => s.planned_weight)
      : []).filter((k) => k != null)
    const cell = (field: PlanField) => {
      const isSelected = selection?.row === row.key && selection.week === week && selection.field === field
      const editing = isSelected && draft != null
      const r = evaluator!.cell(row.key, week, field)
      const planned = evaluator!.plannedSets(row.key, week)
      let text: string
      if (editing) text = draft
      else if (r.error) text = '!'
      else if (field === 'kg' && otherHere) text = !optionKgs.length ? '–' : optionKgs.some((k) => k !== optionKgs[0]) ? optionKgs.map(fmt).join('/') : fmt(optionKgs[0])
      else if (field === 'kg') {
        const kgs = planned.map((s) => toGym(s.kg, variant))
        text = kgs.length > 1 && kgs.some((k) => k !== kgs[0]) ? kgs.map(fmt).join('/') : fmt(toGym(r.value, variant))
      } else if (field === 'reps') {
        text = planned.some((s) => s.reps !== planned[0].reps) ? joinReps(planned) : fmt(r.value)
      } else text = fmt(r.value)
      return (
        <td
          key={field}
          data-cell={`L${row.line}S${week + 1}.${field}`}
          title={r.error ?? (field === 'kg' && otherHere ? `${lookup.exercises.get(here)?.name ?? 'Option'}, si les séances d'ici là sont réussies dans cette salle` : undefined)}
          onClick={() => onCell(row, week, field)}
          className={`cell ${field} ${deload} ${field === 'sets' ? 'week-start' : ''} ${isSelected ? 'selected' : ''} ${
            editing ? 'editing whitespace-nowrap px-1!' : ''
          } ${block.formulas?.[field] ? 'formula' : ''} ${r.error ? 'text-bad font-bold' : ''} ${
            sources.has(`${row.key}|${week}|${field}`) ? 'source' : ''
          } ${text.length > 7 && !editing ? 'narrow text-xs' : ''}`}
        >
          {text}
        </td>
      )
    }

    let real = <span className="grid place-items-center text-dim/40"><NoteIcon size={14} /></span>
    const swapped = done?.find((s) => s.exercise_id && s.exercise_id !== block.exercise_id)
    if (done && swapped) {
      const isOption = optionsOf(block).some((a) => a.exercise_id === swapped.exercise_id)
      const kgs = done.filter((s) => s.exercise_id === swapped.exercise_id).flatMap((s) => s.actual_weight ?? [])
      const aimed = done.filter((s) => s.planned_weight != null)
      const tone = !aimed.length ? 'text-dim' : done.every((s) => (s.actual_reps ?? 0) >= (s.planned_reps ?? 0) && (s.actual_weight ?? 0) >= (s.planned_weight ?? 0)) ? 'text-good' : 'text-warn'
      const name = `${isOption ? 'Option faite :' : 'Remplacé par'} ${lookup.exercises.get(swapped.exercise_id!)?.name ?? 'un autre exercice'}`
      real = (
        <span className={`flex items-center justify-center gap-1.5 whitespace-nowrap ${tone}`} title={name}>
          <SwapIcon size={14} /><span className="sr-only">{name}</span>
          <span className="narrow text-[13px]">{shortReps(done.map((s) => ({ reps: s.actual_reps, kg: null })))}</span>
          {kgs.length > 0 && <strong className="font-bold">{fmt(Math.max(...kgs))}</strong>}
        </span>
      )
    } else if (done) {
      const planned = evaluator!.plannedSets(row.key, week)
      const actual = lookup.actuals.get(block.id)
      const met =
        block.no_sets_mode ||
        (done.length >= planned.length &&
          done.every((s, i) => (s.actual_reps ?? 0) >= (s.planned_reps ?? planned[i]?.reps ?? 0)) &&
          (actual?.kg ?? 0) >= (planned.reduce((m, s) => Math.max(m, s.kg ?? 0), 0) || 0))
      real = (
        <span className={`flex items-center justify-center gap-1.5 whitespace-nowrap ${met ? 'text-good' : 'text-warn'}`} title={met ? 'Objectif atteint' : "Sous l'objectif"}>
          {block.no_sets_mode ? <CheckIcon size={16} /> : (
            <>
              <span className="narrow text-[13px]">{shortReps(done.map((s) => ({ reps: s.actual_reps, kg: null })))}</span>
              {actual?.kg != null && <strong className="font-bold">{fmt(toGym(actual.kg, variant))}</strong>}
              {!met && <span aria-label="sous l'objectif">↓</span>}
            </>
          )}
        </span>
      )
    }

    return (
      <Fragment key={week}>
        {block.no_sets_mode ? (
          <td
            colSpan={3}
            className={`cell week-start ${deload} ${selection?.row === row.key && selection.week === week ? 'selected' : ''}`}
            onClick={() => {
              select({ row: row.key, week, field: 'sets' })
              setMenu({ type: 'details', row, week })
            }}
          >
            {block.duration_minutes ? `${fmt(block.duration_minutes)} min` : 'Libre'}
          </td>
        ) : (
          FIELDS.map(cell)
        )}
        <td className={`real px-1! text-center ${['reel', 'rreps', 'ok', 'rpe'].some((m) => sources.has(`${row.key}|${week}|${m}`)) ? 'source' : ''}`}>
          <button
            type="button" className="h-10 w-full rounded-sm hover:bg-raised"
            aria-label={`${done ? 'Modifier' : 'Noter'} la perf L${row.line}, semaine ${week + 1}`}
            onClick={() => commit() && setMenu({ type: 'log', slot: sheet!.slots.find((s) => s.key === row.slotKey)!, week, row: row.key })}
          >
            {real}
          </button>
        </td>
      </Fragment>
    )
  }
}

const HeadCells = () => (
  <>
    <th className="week-start min-w-(--w-sets)">Sér.</th>
    <th className="min-w-(--w-reps)">Reps</th>
    <th className="min-w-(--w-kg)">Kg</th>
    <th className="min-w-(--w-real)">Réel</th>
  </>
)

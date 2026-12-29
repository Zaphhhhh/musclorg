import {
  useEffect, useId, useRef, useState, useSyncExternalStore,
  type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes,
} from 'react'
import type { Gym } from '../types/exercise'
import { fmt, parseNum } from '../lib/format'
import { CloseIcon } from './icons'

const VARIANTS = {
  primary: 'bg-accent text-white hover:bg-accent-hi font-semibold',
  secondary: 'bg-raised text-ink hover:bg-line',
  ghost: 'text-dim hover:text-ink hover:bg-raised',
  danger: 'text-bad border border-line hover:bg-raised',
}

export function Button({
  variant = 'secondary', size = 'md', className = '', ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: keyof typeof VARIANTS; size?: 'sm' | 'md' | 'lg' }) {
  const sizes = { sm: 'h-9 px-3 text-sm', md: 'h-11 px-4 text-[15px]', lg: 'h-14 px-6 text-lg' }
  return (
    <button
      type="button"
      className={`inline-flex items-center justify-center gap-2 rounded-md whitespace-nowrap transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${sizes[size]} ${VARIANTS[variant]} ${className}`}
      {...props}
    />
  )
}

export function IconButton({ label, className = '', ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={`inline-flex size-10 shrink-0 items-center justify-center rounded-md text-dim transition-colors hover:bg-raised hover:text-ink disabled:opacity-30 ${className}`}
      {...props}
    />
  )
}

export function Label({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-sm text-dim">{label}</span>
      {children}
      {hint && <span className="text-[13px] leading-snug text-dim">{hint}</span>}
    </label>
  )
}

export function Input({ label, hint, className = '', ...props }: InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: ReactNode }) {
  return (
    <Label label={label} hint={hint}>
      <input className={`field ${className}`} {...props} />
    </Label>
  )
}

// Champ numerique qui accepte la virgule et n'efface pas une saisie en cours.
export function NumberField({
  label, hint, value, onChange, unit,
}: { label: string; hint?: ReactNode; value: number | null; onChange: (v: number | null) => void; unit?: string }) {
  const [text, setText] = useState(fmt(value))
  const [seen, setSeen] = useState(value)
  if (value !== seen) {
    setSeen(value)
    if (parseNum(text) !== value) setText(fmt(value))
  }
  return (
    <Label label={unit ? `${label} (${unit})` : label} hint={hint}>
      <input
        className="field"
        inputMode="decimal"
        value={text}
        onChange={(e) => {
          setText(e.target.value)
          const n = parseNum(e.target.value)
          if (n != null || e.target.value.trim() === '') {
            setSeen(n)
            onChange(n)
          }
        }}
      />
    </Label>
  )
}

export function Select({
  label, options, className = '', ...props
}: SelectHTMLAttributes<HTMLSelectElement> & { label?: string; options: { value: string; label: string }[] }) {
  const select = (
    <select className={`field pr-8 ${className}`} {...props}>
      {options.map((o) => (
        <option key={o.value} value={o.value}>{o.label}</option>
      ))}
    </select>
  )
  return label ? <Label label={label}>{select}</Label> : select
}

export function Checkbox({ label, checked, onChange }: { label: ReactNode; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex min-h-11 cursor-pointer items-center gap-3 text-[15px]">
      <input type="checkbox" className="size-5 accent-accent" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>{label}</span>
    </label>
  )
}

export function Segmented<T extends string>({
  label, value, options, onChange,
}: { label: string; value: T; options: { value: T; label: ReactNode }[]; onChange: (v: T) => void }) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex max-w-full overflow-x-auto rounded-md bg-panel p-1">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          onClick={() => onChange(o.value)}
          className={`inline-flex h-9 items-center gap-2 rounded-sm px-3 text-sm whitespace-nowrap transition-colors ${
            o.value === value ? 'bg-raised font-semibold text-ink' : 'text-dim hover:text-ink'
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

export function Modal({ title, onClose, children, footer }: { title: ReactNode; onClose: () => void; children: ReactNode; footer?: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  useEffect(() => {
    const dialog = ref.current
    if (dialog && !dialog.open) dialog.showModal()
  }, [])
  return (
    <dialog
      ref={ref}
      className="sheet-dialog"
      aria-labelledby={id}
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
      onMouseDown={(e) => e.target === ref.current && onClose()}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <div className="flex max-h-[inherit] flex-col">
        <header className="flex items-center justify-between gap-3 py-3 pr-3 pl-5">
          <h2 id={id} className="text-lg">{title}</h2>
          <IconButton label="Fermer" onClick={onClose}><CloseIcon /></IconButton>
        </header>
        <div className="flex-1 overflow-y-auto px-5 pb-5">{children}</div>
        {footer && (
          <footer className="flex flex-wrap justify-end gap-2 border-t border-line px-5 pt-3 pb-[max(12px,env(safe-area-inset-bottom))]">
            {footer}
          </footer>
        )}
      </div>
    </dialog>
  )
}

// --- Confirmation : await ask({...}) depuis n'importe ou ---

interface Question { title: string; body: ReactNode; action: string }
let question: (Question & { resolve: (ok: boolean) => void }) | null = null
const watchers = new Set<() => void>()
const setQuestion = (q: typeof question) => {
  question = q
  watchers.forEach((fn) => fn())
}

// eslint-disable-next-line react-refresh/only-export-components
export const ask = (q: Question) => new Promise<boolean>((resolve) => setQuestion({ ...q, resolve }))

export function AskHost() {
  const q = useSyncExternalStore((fn) => (watchers.add(fn), () => void watchers.delete(fn)), () => question)
  if (!q) return null
  const answer = (ok: boolean) => {
    q.resolve(ok)
    setQuestion(null)
  }
  return (
    <Modal
      title={q.title}
      onClose={() => answer(false)}
      footer={
        <>
          <Button variant="ghost" onClick={() => answer(false)}>Annuler</Button>
          <Button variant="primary" onClick={() => answer(true)}>{q.action}</Button>
        </>
      }
    >
      <div className="text-[15px] leading-relaxed text-dim">{q.body}</div>
    </Modal>
  )
}

// Un disque vu de face : la couleur identifie la salle.
export function Plate({ color, size = 14 }: { color: string; size?: number }) {
  return (
    <span
      aria-hidden
      className="inline-block shrink-0 rounded-full"
      style={{ width: size, height: size, background: `radial-gradient(circle, transparent 22%, ${color} 24%)` }}
    />
  )
}

export function GymLabel({ gym }: { gym: Gym | null | undefined }) {
  return (
    <span className="inline-flex min-w-0 items-center gap-2">
      <Plate color={gym?.color ?? 'var(--color-dim)'} />
      <span className="truncate">{gym?.name ?? 'Programme'}</span>
    </span>
  )
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-start gap-3 rounded-lg bg-panel p-6">
      <h2 className="text-lg">{title}</h2>
      <div className="flex max-w-prose flex-col items-start gap-4 text-[15px] leading-relaxed text-dim">{children}</div>
    </div>
  )
}

export function Page({ title, actions, children }: { title: ReactNode; actions?: ReactNode; children: ReactNode }) {
  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-4 pt-6 pb-10 md:px-8 md:pt-9">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="wide text-2xl md:text-3xl">{title}</h1>
        {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
      </header>
      {children}
    </main>
  )
}

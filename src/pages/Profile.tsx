import { useState, type FormEvent } from 'react'
import { Button, Input, NumberField, Page, Select, Label } from '../components/ui'
import { supabase } from '../lib/supabase'
import { authError } from '../store/auth'
import { saveBodyWeight } from '../store/actions'
import { useLookup, useStore } from '../store/hooks'
import { download, toBackup, toCsv } from '../lib/export'
import { plural, todayISO } from '../lib/format'
import { mutate } from '../store/store'
import { update } from '../store/tables'
import { EXPERIENCE_LABELS, EXPERIENCE_LEVELS, GOALS, SEX_OPTIONS, SPORTS, accented, type Profile } from '../types/profile'

const options = (values: readonly string[]) => [{ value: '', label: 'Non précisé' }, ...values.map((v) => ({ value: v, label: accented(v) }))]

export default function ProfilePage() {
  const { tables, pending } = useStore()
  const profile = tables.profiles[0]
  return (
    <Page
      title="Profil"
      actions={
        <Button
          onClick={() => void supabase.auth.signOut()} disabled={pending > 0}
          title={pending > 0 ? 'Des modifications attendent encore le réseau' : undefined}
        >
          Se déconnecter
        </Button>
      }
    >
      {profile && <ProfileForm key={profile.id} profile={profile} />}
      <ExportSection />
      <div className="grid gap-8 border-t border-line pt-6 md:grid-cols-2">
        <AccountForm kind="email" />
        <AccountForm kind="password" />
      </div>
    </Page>
  )
}

function ExportSection() {
  const { tables } = useStore()
  const lookup = useLookup()
  const sets = tables.set_logs.filter((s) => s.completed).length
  return (
    <section className="flex flex-col gap-3 border-t border-line pt-6">
      <h2 className="text-lg">Exporter tes données</h2>
      <p className="max-w-prose text-[15px] leading-relaxed text-dim">
        Le tableau contient {plural(sets, 'série')}, une par ligne, et s'ouvre dans Excel. La sauvegarde contient tout, programmes et formules compris.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button disabled={!sets} onClick={() => download('csv', toCsv(tables, lookup))}>Tableau des séries (CSV)</Button>
        <Button onClick={() => download('json', toBackup(tables))}>Sauvegarde complète (JSON)</Button>
      </div>
    </section>
  )
}

function ProfileForm({ profile }: { profile: Profile }) {
  const [draft, setDraft] = useState(profile)
  const [saved, setSaved] = useState(false)
  const patch = (p: Partial<Profile>) => {
    setDraft((d) => ({ ...d, ...p }))
    setSaved(false)
  }
  const submit = (e: FormEvent) => {
    e.preventDefault()
    const { id: _id, created_at: _c, updated_at: _u, weight_kg, ...data } = draft
    mutate([update('profiles', profile.id, weight_kg == null ? { ...data, weight_kg } : data)])
    // Un poids change ici est une pesee du jour, pour garder l'historique.
    if (weight_kg != null && weight_kg > 0 && weight_kg !== profile.weight_kg) saveBodyWeight(todayISO(), weight_kg)
    setSaved(true)
  }
  const sports = draft.sports ?? []
  // La base stocke "homme", la liste affiche "Homme".
  const sex = SEX_OPTIONS.find((s) => s.toLowerCase() === draft.sex?.toLowerCase()) ?? ''

  return (
    <form onSubmit={submit} className="flex max-w-2xl flex-col gap-4">
      <Input label="Pseudo" value={draft.display_name ?? ''} onChange={(e) => patch({ display_name: e.target.value || null })} />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Select label="Sexe" value={sex} options={options(SEX_OPTIONS)} onChange={(e) => patch({ sex: e.target.value.toLowerCase() || null })} />
        <NumberField label="Âge" value={draft.age} onChange={(age) => patch({ age })} />
        <NumberField label="Poids" unit="kg" value={draft.weight_kg} onChange={(weight_kg) => patch({ weight_kg })} />
        <NumberField label="Taille" unit="cm" value={draft.height_cm} onChange={(height_cm) => patch({ height_cm })} />
        <NumberField label="Envergure" unit="cm" value={draft.wingspan_cm} onChange={(wingspan_cm) => patch({ wingspan_cm })} />
        <Label label="Début de pratique">
          <input type="month" className="field" value={draft.training_start_date?.slice(0, 7) ?? ''} onChange={(e) => patch({ training_start_date: e.target.value ? `${e.target.value}-01` : null })} />
        </Label>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Select label="Niveau" value={draft.experience_level ?? ''} onChange={(e) => patch({ experience_level: (e.target.value || null) as Profile['experience_level'] })} options={[{ value: '', label: 'Non précisé' }, ...EXPERIENCE_LEVELS.map((l) => ({ value: l, label: EXPERIENCE_LABELS[l] }))]} />
        <Select label="Objectif" value={draft.goal ?? ''} options={options(GOALS)} onChange={(e) => patch({ goal: e.target.value || null })} />
      </div>
      <fieldset>
        <legend className="mb-2 text-sm text-dim">Sports pratiqués</legend>
        <div className="flex flex-wrap gap-1.5">
          {SPORTS.map((s) => {
            const on = sports.includes(s)
            return (
              <button key={s} type="button" aria-pressed={on} onClick={() => patch({ sports: on ? sports.filter((x) => x !== s) : [...sports, s] })} className={`h-9 rounded-md px-3 text-sm ${on ? 'bg-ink font-semibold text-bg' : 'bg-raised text-dim hover:text-ink'}`}>
                {accented(s)}
              </button>
            )
          })}
        </div>
      </fieldset>
      <div className="flex items-center gap-3">
        <Button type="submit" variant="primary">Enregistrer</Button>
        {saved && <span role="status" className="text-good">Profil enregistré.</span>}
      </div>
    </form>
  )
}

function AccountForm({ kind }: { kind: 'email' | 'password' }) {
  const [value, setValue] = useState('')
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ text: string; bad: boolean } | null>(null)
  const email = kind === 'email'

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!email && value !== confirm) return setMessage({ text: 'Les deux mots de passe ne correspondent pas.', bad: true })
    setBusy(true)
    const { error } = await supabase.auth.updateUser(email ? { email: value } : { password: value })
    setBusy(false)
    if (error) return setMessage({ text: authError(error), bad: true })
    setMessage({ text: email ? `Confirme le changement depuis le lien envoyé à ${value}. D'ici là, ton email actuel reste valable.` : 'Mot de passe modifié.', bad: false })
    setValue('')
    setConfirm('')
  }
  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <h2 className="text-lg">{email ? "Changer d'email" : 'Changer de mot de passe'}</h2>
      <Input label={email ? 'Nouvel email' : 'Nouveau mot de passe'} type={email ? 'email' : 'password'} minLength={email ? undefined : 6} autoComplete={email ? 'email' : 'new-password'} required value={value} onChange={(e) => setValue(e.target.value)} />
      {!email && <Input label="Confirmer" type="password" minLength={6} autoComplete="new-password" required value={confirm} onChange={(e) => setConfirm(e.target.value)} />}
      {message && <p role="alert" className={message.bad ? 'text-bad' : 'text-good'}>{message.text}</p>}
      <Button type="submit" className="self-start" disabled={busy}>{email ? "Changer l'email" : 'Changer le mot de passe'}</Button>
    </form>
  )
}

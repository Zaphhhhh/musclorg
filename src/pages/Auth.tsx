import { useState, type FormEvent } from 'react'
import { Button, Input } from '../components/ui'
import { supabase } from '../lib/supabase'
import { authError } from '../store/auth'

export default function AuthPage() {
  const [mode, setMode] = useState<'signin' | 'signup'>('signin')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ text: string; bad: boolean } | null>(null)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setMessage(null)
    const { error } =
      mode === 'signin'
        ? await supabase.auth.signInWithPassword({ email, password })
        : await supabase.auth.signUp({ email, password })
    setBusy(false)
    if (error) setMessage({ text: authError(error), bad: true })
    else if (mode === 'signup') setMessage({ text: 'Compte créé. Confirme ton email pour te connecter.', bad: false })
  }

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-sm flex-col justify-center gap-8 px-5 py-10">
      <div className="flex items-center gap-4">
        <img src="/favicon.svg" alt="" className="size-14" />
        <h1 className="wide text-4xl font-extrabold">MusclOrg</h1>
      </div>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <Input label="Email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        <Input
          label="Mot de passe" type="password" minLength={6} required value={password}
          autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
          onChange={(e) => setPassword(e.target.value)}
        />
        {message && <p role="alert" className={message.bad ? 'text-bad' : 'text-good'}>{message.text}</p>}
        <Button type="submit" variant="primary" size="lg" disabled={busy}>
          {mode === 'signin' ? 'Se connecter' : 'Créer mon compte'}
        </Button>
        <Button variant="ghost" onClick={() => { setMode(mode === 'signin' ? 'signup' : 'signin'); setMessage(null) }}>
          {mode === 'signin' ? 'Pas encore de compte ? En créer un' : 'Déjà un compte ? Se connecter'}
        </Button>
      </form>
    </main>
  )
}

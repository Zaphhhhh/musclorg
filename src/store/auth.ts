import { useEffect, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase } from '../lib/supabase'
import { start, stop } from './store'

export function useSession() {
  const [session, setSession] = useState<Session | null | undefined>(undefined)
  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((event, next) => {
      setSession(next)
      // Hors du callback : supabase-js garde un verrou tant qu'il s'execute.
      if (next) setTimeout(() => void start(next.user.id))
      else if (event === 'SIGNED_OUT') stop()
    })
    return () => data.subscription.unsubscribe()
  }, [])
  return session
}

const MESSAGES: Record<string, string> = {
  invalid_credentials: 'Email ou mot de passe incorrect.',
  email_not_confirmed: "Confirme d'abord ton email : le lien est dans ta boîte de réception.",
  user_already_exists: 'Un compte existe déjà avec cet email.',
  weak_password: 'Mot de passe trop court : 6 caractères minimum.',
  over_request_rate_limit: 'Trop de tentatives. Réessaie dans quelques minutes.',
}
export const authError = (e: { code?: string; message: string }) =>
  MESSAGES[e.code ?? ''] ??
  (/fetch|network/i.test(e.message) ? 'Pas de connexion au serveur. Vérifie ton réseau et réessaie.' : e.message)

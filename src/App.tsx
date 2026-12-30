import { Fragment, lazy, Suspense, type ReactNode } from 'react'
import { BrowserRouter, Navigate, NavLink, Outlet, Route, Routes, useParams } from 'react-router-dom'
import { ChartIcon, PlateIcon, SheetIcon, TodayIcon, UserIcon } from './components/icons'
import { AskHost, Button } from './components/ui'
import AuthPage from './pages/Auth'
import ExercisesPage from './pages/Exercises'
import HomePage from './pages/Home'
import ProfilePage from './pages/Profile'
import ProgramPage from './pages/Program'
import ProgramsPage from './pages/Programs'
import ReportPage from './pages/Report'
import TrainPage from './pages/Train'
import { useSession } from './store/auth'
import { useStore } from './store/hooks'
import { dismissError, load } from './store/store'
import { supabase } from './lib/supabase'

// recharts pese lourd et ne sert que la
const ProgressPage = lazy(() => import('./pages/Progress'))

export default function App() {
  const session = useSession()
  if (session === undefined) return <Splash />
  if (session === null) return <AuthPage />
  return (
    <BrowserRouter>
      <Ready>
        <Routes>
          <Route path="/train/:sessionId" element={<TrainPage />} />
          <Route path="/workout/:sessionId" element={<OldWorkoutLink />} />
          <Route element={<Shell />}>
            <Route path="/" element={<HomePage />} />
            <Route path="/programs" element={<ProgramsPage />} />
            <Route path="/programs/:id" element={<ProgramPage />} />
            <Route path="/programs/:id/bilan/:phaseId" element={<ReportPage />} />
            <Route path="/history" element={<ProgressPage />} />
            <Route path="/exercises" element={<ExercisesPage />} />
            <Route path="/profile" element={<ProfilePage />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Ready>
      <AskHost />
    </BrowserRouter>
  )
}

function OldWorkoutLink() {
  const { sessionId } = useParams()
  return <Navigate to={`/train/${sessionId}`} replace />
}

const Splash = () => <div className="grid min-h-dvh place-items-center text-dim">Chargement…</div>

function Ready({ children }: { children: ReactNode }) {
  const { status, error, pending, offline, missing } = useStore()
  if (status === 'loading') return <Splash />
  if (status === 'needs-migration') {
    const files = ['migration_v2', 'migration_v3', 'migration_v4'].slice(missing === 'session_blocks' ? 2 : missing === 'body_weights' ? 1 : 0)
    return (
      <Blocking title="La base n'est pas encore à jour">
        <p>
          Cette version a besoin de nouvelles colonnes. Ouvre l'éditeur SQL de Supabase et exécute, dans cet ordre, le contenu de{' '}
          {files.map((f, i) => <Fragment key={f}>{i > 0 && ', puis '}<code className="text-ink">supabase/{f}.sql</code></Fragment>)}. Tes données actuelles sont conservées.
        </p>
      </Blocking>
    )
  }
  if (status === 'error') {
    return <Blocking title="Impossible de charger tes données"><p>{error}</p></Blocking>
  }
  return (
    <>
      {children}
      {error ? (
        <button
          type="button"
          onClick={dismissError}
          className="fixed inset-x-3 top-3 z-50 mx-auto max-w-lg rounded-md bg-bad px-4 py-3 text-left text-sm font-medium text-bg"
        >
          {error} (toucher pour fermer)
        </button>
      ) : (
        offline && (
          <p role="status" className="pointer-events-none fixed inset-x-0 bottom-24 z-50 mx-auto w-fit rounded-md bg-warn px-3 py-1 text-[13px] font-medium text-bg">
            Hors ligne{pending > 0 && ` · ${pending} à envoyer`}
          </p>
        )
      )}
    </>
  )
}

function Blocking({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="mx-auto flex min-h-dvh max-w-lg flex-col justify-center gap-4 px-5">
      <h1 className="wide text-2xl">{title}</h1>
      <div className="leading-relaxed text-dim">{children}</div>
      <div className="flex gap-2">
        <Button variant="primary" onClick={() => void load()}>Réessayer</Button>
        <Button variant="ghost" onClick={() => void supabase.auth.signOut()}>Se déconnecter</Button>
      </div>
    </main>
  )
}

const NAV = [
  { to: '/', label: 'Séance', icon: <TodayIcon /> },
  { to: '/programs', label: 'Tableur', icon: <SheetIcon /> },
  { to: '/history', label: 'Progrès', icon: <ChartIcon /> },
  { to: '/exercises', label: 'Exos', icon: <PlateIcon /> },
  { to: '/profile', label: 'Profil', icon: <UserIcon /> },
]

function Shell() {
  return (
    <div className="md:pl-24">
      <div className="min-h-dvh pb-[var(--nav-h)]">
        <Suspense fallback={<Splash />}>
          <Outlet />
        </Suspense>
      </div>
      <nav
        aria-label="Navigation principale"
        className="fixed inset-x-0 bottom-0 z-30 flex border-t border-line bg-panel pb-[env(safe-area-inset-bottom)] md:inset-y-0 md:right-auto md:w-24 md:flex-col md:gap-1 md:border-t-0 md:border-r md:px-2 md:py-5"
      >
        <img src="/favicon.svg" alt="MusclOrg" className="mx-auto mb-5 hidden size-10 md:block" />
        {NAV.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.to === '/'}
            className={({ isActive }) =>
              `flex h-[57px] flex-1 flex-col items-center justify-center gap-1 rounded-md text-xs md:h-16 md:flex-none ${
                isActive ? 'font-semibold text-ink md:bg-raised' : 'text-dim hover:text-ink'
              }`
            }
          >
            {item.icon}
            {item.label}
          </NavLink>
        ))}
      </nav>
    </div>
  )
}

import { useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { BackIcon, MoreIcon, PlusIcon } from '../components/icons'
import { Button, Empty, IconButton, Page } from '../components/ui'
import { nextPlace } from '../lib/current'
import { CycleForm, CycleMenu } from '../sheet/CycleForms'
import { SheetGrid } from '../sheet/SheetGrid'
import { useLookup, usePrograms } from '../store/hooks'

export default function ProgramPage() {
  const { id } = useParams()
  const [params, setParams] = useSearchParams()
  const program = usePrograms().find((p) => p.id === id)
  const lookup = useLookup()
  const [modal, setModal] = useState<'new' | 'menu' | null>(null)

  if (!program) {
    return (
      <Page title="Programme introuvable">
        <Link to="/programs"><Button>Voir mes programmes</Button></Link>
      </Page>
    )
  }

  const place = nextPlace(program, lookup)
  const current = place.next ?? place.last
  const phase =
    program.phases.find((p) => p.id === params.get('cycle')) ??
    program.phases.find((p) => p.id === current?.phase.id) ??
    program.phases[0]
  const open = (cycle: string) => setParams({ cycle }, { replace: true })

  return (
    <div className="flex h-[calc(100dvh-var(--nav-h))] flex-col">
      <header className="flex items-center gap-1 px-2 pt-2 md:px-4 md:pt-3">
        <Link to="/programs" aria-label="Tous les programmes" className="grid size-10 shrink-0 place-items-center rounded-md text-dim hover:bg-raised hover:text-ink">
          <BackIcon />
        </Link>
        <h1 className="mr-3 hidden max-w-56 truncate text-lg lg:block">{program.name}</h1>
        <div role="tablist" aria-label="Cycles" className="flex min-w-0 flex-1 gap-1 no-bar overflow-x-auto">
          {program.phases.map((p) => (
            <button
              key={p.id}
              type="button"
              role="tab"
              aria-selected={p.id === phase?.id}
              onClick={() => open(p.id)}
              className={`h-10 shrink-0 rounded-md px-4 text-[15px] ${p.id === phase?.id ? 'bg-raised font-semibold' : 'text-dim hover:text-ink'}`}
            >
              {p.name}
            </button>
          ))}
          <button type="button" onClick={() => setModal('new')} className="flex h-10 shrink-0 items-center gap-1.5 rounded-md px-3 text-[15px] text-dim hover:text-ink">
            <PlusIcon size={16} /> Cycle
          </button>
        </div>
        {phase && <IconButton label="Options du cycle" onClick={() => setModal('menu')}><MoreIcon /></IconButton>}
      </header>

      {phase ? (
        <SheetGrid key={phase.id} phase={phase} currentWeekId={current?.week.id} />
      ) : (
        <div className="p-4 md:p-8">
          <Empty title="Ajoute un premier cycle">
            <p>Choisis sa durée et ses décharges. Tu poses ensuite tes séances et tes exos une seule fois, sur toutes les semaines.</p>
            <Button variant="primary" onClick={() => setModal('new')}>Créer un cycle</Button>
          </Empty>
        </div>
      )}

      {modal === 'new' && <CycleForm program={program} onClose={() => setModal(null)} onCreated={open} />}
      {modal === 'menu' && phase && (
        <CycleMenu program={program} phase={phase} onClose={() => setModal(null)} onOpen={open} />
      )}
    </div>
  )
}

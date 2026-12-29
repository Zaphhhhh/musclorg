import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Button, Empty, IconButton, Input, Modal, Page, ask } from '../components/ui'
import { MoreIcon } from '../components/icons'
import { getActiveProgram, setActiveProgram } from '../lib/current'
import { plural } from '../lib/format'
import { createProgram, deleteProgram, updateProgram } from '../store/actions'
import { useLookup, usePrograms } from '../store/hooks'
import type { ProgramWithTree } from '../types/program'

export default function ProgramsPage() {
  const programs = usePrograms()
  const navigate = useNavigate()
  const [editing, setEditing] = useState<ProgramWithTree | 'new' | null>(null)
  const active = getActiveProgram(programs)

  return (
    <Page title="Programmes" actions={<Button variant="primary" onClick={() => setEditing('new')}>Nouveau programme</Button>}>
      {programs.length === 0 ? (
        <Empty title="Crée ton premier programme">
          <p>Un programme contient tes cycles. Chaque cycle est un tableur : une colonne par semaine, une ligne par exercice.</p>
        </Empty>
      ) : (
        <ul className="flex flex-col gap-2">
          {programs.map((p) => (
            <li key={p.id} className="flex items-center gap-2 rounded-lg bg-panel pr-2">
              <Link to={`/programs/${p.id}`} onClick={() => setActiveProgram(p.id)} className="min-w-0 flex-1 p-4 hover:text-link">
                <span className="flex items-center gap-2 text-lg font-semibold">
                  <span className="truncate">{p.name}</span>
                  {p.id === active?.id && <span className="rounded-sm bg-raised px-2 py-0.5 text-xs font-normal text-dim">Actif</span>}
                </span>
                <span className="mt-0.5 block truncate text-sm text-dim">
                  {p.phases.length ? p.phases.map((ph) => `${ph.name} (${plural(ph.weeks.length, 'semaine')})`).join(', ') : 'Aucun cycle'}
                </span>
              </Link>
              <IconButton label={`Modifier ${p.name}`} onClick={() => setEditing(p)}><MoreIcon /></IconButton>
            </li>
          ))}
        </ul>
      )}
      {editing && (
        <ProgramForm
          program={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onCreated={(id) => {
            setActiveProgram(id)
            navigate(`/programs/${id}`)
          }}
        />
      )}
    </Page>
  )
}

function ProgramForm({ program, onClose, onCreated }: { program: ProgramWithTree | null; onClose: () => void; onCreated: (id: string) => void }) {
  const [name, setName] = useState(program?.name ?? '')
  const [description, setDescription] = useState(program?.description ?? '')
  const { logsBySession } = useLookup()

  const save = () => {
    const data = { name: name.trim(), description: description.trim() || null }
    if (program) updateProgram(program.id, data)
    else onCreated(createProgram(data.name, data.description).id)
    onClose()
  }
  const destroy = async () => {
    if (!program) return
    const logs = program.phases
      .flatMap((p) => p.weeks).flatMap((w) => w.sessions)
      .reduce((n, s) => n + (logsBySession.get(s.id)?.length ?? 0), 0)
    const ok = await ask({
      title: `Supprimer ${program.name} ?`,
      body: logs
        ? `${plural(logs, 'séance')} de ton historique partiront avec. C'est définitif.`
        : "Tous ses cycles seront supprimés. C'est définitif.",
      action: 'Supprimer le programme',
    })
    if (ok) {
      deleteProgram(program.id)
      onClose()
    }
  }

  return (
    <Modal
      title={program ? 'Modifier le programme' : 'Nouveau programme'}
      onClose={onClose}
      footer={
        <>
          {program && <Button variant="danger" className="mr-auto" onClick={destroy}>Supprimer</Button>}
          <Button variant="primary" disabled={!name.trim()} onClick={save}>{program ? 'Enregistrer' : 'Créer'}</Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Input label="Nom" autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Push Pull Legs" />
        <Input label="Description (facultatif)" value={description} onChange={(e) => setDescription(e.target.value)} />
      </div>
    </Modal>
  )
}

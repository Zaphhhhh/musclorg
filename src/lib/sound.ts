// Signal de fin de repos. Un navigateur n'autorise le son qu'apres un geste :
// unlockSound() est appele a chaque appui pendant la seance.

const KEY = 'musclorg:son'
let ctx: AudioContext | null = null

export const soundOn = () => localStorage.getItem(KEY) !== 'non'
export const rememberSound = (on: boolean) => localStorage.setItem(KEY, on ? 'oui' : 'non')

export function unlockSound() {
  if (!('AudioContext' in window)) return
  ctx ??= new AudioContext()
  if (ctx.state !== 'running') ctx.resume().catch(() => {}) // refuse : la vibration reste
}

// Programme le signal dans `delay` secondes. L'horloge audio continue de tourner
// quand l'onglet passe en arriere-plan, contrairement aux minuteurs JS.
// Renvoie de quoi l'annuler, ou null si le son n'est pas disponible.
export function scheduleChime(delay: number): (() => void) | null {
  if (!ctx || ctx.state !== 'running') return null
  const start = ctx.currentTime + delay
  const notes = [0, 0.22, 0.44].map((at, i) => {
    const osc = ctx!.createOscillator()
    const gain = ctx!.createGain()
    osc.frequency.value = i === 2 ? 1175 : 880
    gain.gain.setValueAtTime(0.0001, start + at)
    gain.gain.exponentialRampToValueAtTime(0.5, start + at + 0.02)
    gain.gain.exponentialRampToValueAtTime(0.0001, start + at + (i === 2 ? 0.45 : 0.18))
    osc.connect(gain).connect(ctx!.destination)
    osc.start(start + at)
    osc.stop(start + at + 0.5)
    return osc
  })
  return () => notes.forEach((n) => n.stop())
}

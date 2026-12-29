import type { gameLocalDoc, TouchGestureProfile, TouchGestureAction } from '@appTypes/models'
import log from 'electron-log/main.js'

export interface ProcessObservation {
  pid: number
  path: string
}

export interface TouchTarget extends ProcessObservation {
  extendTaps?: boolean
  swipeUp?: TouchGestureAction
  swipeDown?: TouchGestureAction
  twoFingerTap?: TouchGestureAction
}

const validActions = new Set<TouchGestureAction>([
  'off',
  'wheelUp',
  'wheelDown',
  'backspace',
  'pageUp',
  'pageDown',
  'rightClick',
  'escape'
])

function active(config?: TouchGestureProfile | null): config is TouchGestureProfile {
  if (config?.enabled !== true) return false
  const actions = [config.swipeUp, config.swipeDown, config.twoFingerTap]
  return (
    actions.every((action) => validActions.has(action)) &&
    actions.some((action) => action !== 'off')
  )
}

export interface GameEvent {
  id: string
  pid: number
  path: string
  status: 'started' | 'terminated'
}

function normalizeGamePath(path: string): string {
  return path
    .toLowerCase()
    .replace(/[\\/]+$/, '')
    .replaceAll('/', '\\')
}

// normalized monitor path (directory, executable path, or filename) -> game ID.
const known = new Map<string, string>()
// Undefined inherits the library profile. Null prevents fallback for a stale
// executable or an explicit engine-level native touch preference.
const touchClicks = new Map<
  string,
  { path: string; extendTaps: boolean; profile?: TouchGestureProfile | null }
>()
const running = new Map<string, { id: string; pid: number; path: string }>()

// Setup the path index from local game documents; running records survive replacement.
export function replace(docs: gameLocalDoc[]): void {
  known.clear()
  touchClicks.clear()
  for (const doc of docs) updateKnownGame(doc._id, doc)
}

// Update known game list directly from the database change, without a second read.
export function updateKnownGame(gameId: string, doc?: gameLocalDoc): void {
  remove(gameId, true)
  if (!doc) return
  const pair = getLocalGamePair(doc)
  if (pair) add(pair[1], pair[0])
  if (!pair) return
  const { mode, fileConfig } = doc.launcher
  const tracker = doc.launcher[`${mode}Config`]
  const executable = /^[a-z]:[\\/].+\.exe$/i
  const viaTracker = mode !== 'file' || !executable.test(fileConfig?.path)
  // A shortcut, script or URL need not launch its tracker directly. Only a
  // full tracked executable can bind gestures. A folder or filename cannot.
  if (viaTracker && tracker.monitorMode !== 'file') return
  const selected = viaTracker ? tracker.monitorPath : fileConfig.path
  if (typeof selected !== 'string' || !executable.test(selected)) return
  const path = normalizeGamePath(selected)
  const extendTaps = !viaTracker && selected === doc.launcher.touchClickPath
  const config = doc.launcher.touchGestures
  let profile: TouchGestureProfile | null | undefined
  if (config != null) {
    profile =
      config.path === selected && (config.viaTracker === true) === viaTracker ? config : null
  } else if (doc.launcher.kirikiriTouch === 'native' || mode !== 'file') {
    profile = null
  }
  touchClicks.set(gameId, { path, extendTaps, profile })
}

function getLocalGamePair(doc: gameLocalDoc): [string, string] | undefined {
  const mode = doc.launcher?.mode
  if (!mode) {
    log.warn(
      `[Monitor] Detected an undefined local game launcher mode, database may be corrupt. Local doc id: ${doc._id}, path: ${doc?.path?.gamePath}`
    )
    return undefined
  }
  const monitorPath = doc.launcher[`${mode}Config`]?.monitorPath
  if (!monitorPath) {
    // Entries kept for their play history can intentionally have no local file.
    if (mode === 'file' && !doc.path?.gamePath && !doc.launcher.fileConfig?.path) return undefined
    log.warn(
      `[Monitor] Detected an undefined monitorPath. Local doc id: ${doc._id}, mode: ${mode}, game path: ${doc?.path?.gamePath}`
    )
    return undefined
  }
  return [doc._id, monitorPath]
}

function add(path: string, id: string): void {
  known.set(normalizeGamePath(path), id)
}

export function remove(id: string, preserveRunning: boolean): void {
  touchClicks.delete(id)
  for (const [path, gameId] of known) if (gameId === id) known.delete(path)
  if (!preserveRunning) for (const [key, game] of running) if (game.id === id) running.delete(key)
}

function match(path: string): string | undefined {
  const split = path.lastIndexOf('\\')
  if (split < 0) return known.get(path)
  return known.get(path.slice(0, split)) ?? known.get(path) ?? known.get(path.slice(split + 1))
}

export function find(pid: number): { id: string; pid: number; path: string } | undefined {
  return [...running.values()].find((game) => game.pid === pid)
}

// A process may already be in the initial snapshot while its game document
// is still being loaded. Do not let a second launch slip through that gap.
export function observedGameIds(): string[] {
  return [...new Set(Array.from(running.values(), (game) => game.id))]
}

export function touchClickTargets(defaults?: TouchGestureProfile): TouchTarget[] {
  const targets: TouchTarget[] = []
  for (const { id, pid, path } of running.values()) {
    const target = touchClicks.get(id)
    if (target?.path !== path) continue
    const { extendTaps, profile = defaults } = target
    if (active(profile)) {
      const { swipeUp, swipeDown, twoFingerTap } = profile
      targets.push({ pid, path, extendTaps, swipeUp, swipeDown, twoFingerTap })
    } else if (extendTaps) {
      targets.push({ pid, path })
    }
  }
  return targets
}

export function sameTouchTargets(a: TouchTarget[], b: TouchTarget[]): boolean {
  return (
    a.length === b.length &&
    a.every(
      (target, i) =>
        target.pid === b[i].pid &&
        target.path === b[i].path &&
        target.extendTaps === b[i].extendTaps &&
        target.swipeUp === b[i].swipeUp &&
        target.swipeDown === b[i].swipeDown &&
        target.twoFingerTap === b[i].twoFingerTap
    )
  )
}

export function observeProcess(message: {
  pid: number
  path: string
  status: 'started' | 'terminated'
}): GameEvent[] {
  const changes: GameEvent[] = []
  if (message.status === 'started') {
    const path = normalizeGamePath(message.path)
    const id = match(path)
    const key = `${path}-${message.pid}`
    if (!id || running.has(key)) return changes
    const game = { id, path, pid: message.pid }
    running.set(key, game)
    changes.push({ ...game, status: 'started' })
  } else {
    for (const [key, game] of running) {
      if (game.pid !== message.pid) continue
      running.delete(key)
      changes.push({ ...game, status: 'terminated' })
    }
  }
  return changes
}

export function reconcile(processes: ProcessObservation[]): GameEvent[] {
  const changes: GameEvent[] = []
  const alive = new Set(processes.map((process) => process.pid))
  for (const pid of new Set([...running.values()].map((game) => game.pid))) {
    if (!alive.has(pid)) changes.push(...observeProcess({ pid, path: '', status: 'terminated' }))
  }
  for (const process of processes) {
    // Inaccessible paths are still evidence that a known PID is alive.
    if (process.path) changes.push(...observeProcess({ ...process, status: 'started' }))
  }
  return changes
}

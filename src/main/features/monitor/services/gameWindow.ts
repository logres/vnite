import { win32 as path } from 'node:path'

export interface MonitoredProcess {
  path: string
  pid: number
  isRunning: boolean
}

export interface GameWindow {
  handle: number
  pid: number
  area: number
  modal: boolean
  minimized: boolean
}

export interface WindowAccess {
  list(pids: ReadonlySet<number>): GameWindow[]
  executable(pid: number): string
  owner(handle: number): number | undefined
  restore(handle: number): Promise<boolean>
  activate(handle: number): boolean
}

// The renderer identifies a game, never a PID or a window handle. Recheck
// both the executable and the window owner before changing the foreground.
export async function resumeGameWindow(
  processes: readonly MonitoredProcess[],
  os: WindowAccess
): Promise<boolean> {
  const live = new Set<number>()
  for (const p of processes) {
    if (!p.isRunning || p.pid <= 0 || !path.isAbsolute(p.path)) continue
    try {
      const current = os.executable(p.pid)
      if (
        current &&
        path.normalize(current).toLowerCase() === path.normalize(p.path).toLowerCase()
      ) {
        live.add(p.pid)
      }
    } catch {
      // A launcher can exit while the actual game is still running.
      continue
    }
  }
  if (!live.size) return false
  const [game] = os
    .list(live)
    .filter((w) => live.has(w.pid))
    .sort((a, b) => Number(b.modal) - Number(a.modal) || b.area - a.area)
  if (!game) return false
  const { handle, pid, minimized } = game
  if (os.owner(handle) !== pid) return false
  if (minimized && !(await os.restore(handle))) return false
  return os.owner(handle) === pid && os.activate(handle)
}

import type { BrowserWindow } from 'electron'

type WindowTarget = Pick<
  BrowserWindow,
  'isDestroyed' | 'isMinimized' | 'isVisible' | 'restore' | 'show' | 'focus' | 'hide' | 'minimize'
>

// Stream commands are local switches only. Never interpret a game URL or an
// argument following the end-of-options marker as a session command.
export function streamCommand(argv: readonly string[]): boolean | undefined {
  const args = argv.slice(1)
  if (args.some((arg) => /^vnite:\/\//i.test(arg))) return
  const end = args.indexOf('--')
  const options = end < 0 ? args : args.slice(0, end)
  const start = options.includes('--stream-big-picture')
  const stop = options.includes('--end-stream-big-picture')
  return start !== stop ? start : undefined
}

type Visibility = 'visible' | 'tray' | 'minimized'

// One desktop belongs to the whole session, even if the launcher is run
// twice. A disconnect before the library mounts cancels the pending entry.
export class StreamSession {
  private active?: AbortController
  private previous?: Visibility
  private window?: WindowTarget
  private notify?: (active: boolean) => void

  get isActive(): boolean {
    return !!this.active
  }

  // Capture a specific connection. A later reconnect must never revive a
  // pending launch, and disconnecting never kills a process already started.
  get signal(): AbortSignal | undefined {
    return this.active?.signal
  }

  ready(window: WindowTarget, notify: (active: boolean) => void): void {
    this.window = window
    this.notify = notify
    if (this.active) this.present()
    else if (this.previous) this.finished()
  }

  request(active: boolean): void {
    if (active === this.isActive) return
    if (active) {
      this.active = new AbortController()
      this.present(true)
      return
    }

    this.active?.abort()
    this.active = undefined
    if (this.previous && !this.window?.isDestroyed()) this.notify?.(false)
  }

  // On Windows, leaving native fullscreen can make a hidden or minimized
  // BrowserWindow visible. Restore only after the renderer has finished.
  finished(): void {
    if (this.active) return
    const previous = this.previous
    this.previous = undefined
    const window = this.window
    if (!previous || !window || window.isDestroyed()) return
    if (previous === 'tray') window.hide()
    if (previous === 'minimized') window.minimize()
  }

  private present(reconnect = false): void {
    const window = this.window
    if (!window || window.isDestroyed()) return
    if (this.previous === undefined || reconnect) {
      this.previous ??= window.isMinimized() ? 'minimized' : window.isVisible() ? 'visible' : 'tray'
      if (window.isMinimized()) window.restore()
      if (!window.isVisible()) window.show()
      window.focus()
    }
    this.notify?.(true)
  }
}

export const streamSession = new StreamSession()

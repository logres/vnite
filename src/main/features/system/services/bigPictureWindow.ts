import { BrowserWindow } from 'electron'
import { ipcManager } from '~/core/ipc'

interface BigPictureState {
  window: BrowserWindow
  wasFullScreen: boolean
}

let state: BigPictureState | undefined
const observedWindows = new WeakSet<BrowserWindow>()

export function setBigPictureWindow(window: BrowserWindow, enabled: boolean): void {
  if (window.isDestroyed()) return

  if (enabled) {
    if (state?.window === window) return
    const wasFullScreen = window.isFullScreen()
    state = { window, wasFullScreen }
    if (!observedWindows.has(window)) {
      observedWindows.add(window)
      window.once('closed', () => {
        if (state?.window === window) state = undefined
      })
      window.on('leave-full-screen', () => {
        if (state?.window !== window) return
        state = undefined
        ipcManager.sendTo(window.webContents, 'window:big-picture-exited')
      })
    }
    try {
      if (!wasFullScreen) window.setFullScreen(true)
      if (window.isMinimized()) window.restore()
      if (!window.isVisible()) window.show()
      window.focus()
    } catch (error) {
      state = undefined
      throw error
    }
    return
  }

  if (state?.window !== window) return
  const { wasFullScreen } = state
  state = undefined
  if (!window.isDestroyed() && window.isFullScreen() !== wasFullScreen) {
    window.setFullScreen(wasFullScreen)
  }
}

export function restoreBigPictureWindowAfterGameExit(): boolean {
  const window = state?.window
  if (!window || window.isDestroyed()) return false
  if (window.isMinimized()) window.restore()
  if (!window.isVisible()) window.show()
  window.focus()
  return true
}

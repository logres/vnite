import { BrowserWindow } from 'electron'
import { ipcManager } from '~/core/ipc'

interface BigPictureState {
  window: BrowserWindow
  wasFullScreen: boolean
}

let bigPicture: BigPictureState | undefined
const observedWindows = new WeakSet<BrowserWindow>()

export function isBigPictureActive(): boolean {
  return !!bigPicture && !bigPicture.window.isDestroyed()
}

export function isBigPictureWindow(window: BrowserWindow): boolean {
  return bigPicture?.window === window && !window.isDestroyed()
}

export function setBigPictureWindow(window: BrowserWindow, enabled: boolean): void {
  if (window.isDestroyed()) return

  if (enabled) {
    if (bigPicture?.window === window) return
    const wasFullScreen = window.isFullScreen()
    bigPicture = { window, wasFullScreen }
    if (!observedWindows.has(window)) {
      observedWindows.add(window)
      window.once('closed', () => {
        if (bigPicture?.window === window) bigPicture = undefined
      })
      window.on('leave-full-screen', () => {
        if (bigPicture?.window !== window) return
        bigPicture = undefined
        ipcManager.sendTo(window.webContents, 'window:big-picture-exited')
      })
    }
    try {
      if (!wasFullScreen) window.setFullScreen(true)
      if (window.isMinimized()) window.restore()
      if (!window.isVisible()) window.show()
      window.focus()
    } catch (error) {
      bigPicture = undefined
      throw error
    }
    return
  }

  if (bigPicture?.window !== window) return
  const { wasFullScreen } = bigPicture
  bigPicture = undefined
  if (!window.isDestroyed() && window.isFullScreen() !== wasFullScreen) {
    window.setFullScreen(wasFullScreen)
  }
}

export function restoreBigPictureWindowAfterGameExit(): boolean {
  const window = bigPicture?.window
  if (!window || window.isDestroyed()) return false
  if (window.isMinimized()) window.restore()
  if (!window.isVisible()) window.show()
  window.focus()
  return true
}

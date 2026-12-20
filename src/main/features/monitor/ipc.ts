import { BrowserWindow } from 'electron'
import { ipcManager } from '~/core/ipc'
import { isBigPictureWindow } from '~/features/system/services/bigPictureWindow'
import { getMonitorStatus } from './services/connection'
import { getRunningGameIds, resumeGame } from './services/monitor'

export function setupProcessMonitorIPC(): void {
  ipcManager.handle('monitor:get-status', () => getMonitorStatus())
  ipcManager.handle('monitor:active-games', () =>
    getMonitorStatus().state === 'ready' ? getRunningGameIds() : null
  )
  ipcManager.handle('monitor:resume-game', async (event, gameId) => {
    const source = BrowserWindow.fromWebContents(event.sender)
    if (!source || !isBigPictureWindow(source) || !source.isFocused()) return false
    return resumeGame(gameId)
  })
}

import { BrowserWindow } from 'electron'
import { launcherPreset, launcher } from './services'
import { ipcManager } from '~/core/ipc'
import { GameDBManager } from '~/core/database'
import { isBigPictureWindow } from '~/features/system/services/bigPictureWindow'
import { streamSession } from '~/features/system/services/streamSession'
import { inspectKirikiriTouch } from './services/kirikiri'

export function setupLauncherIPC(): void {
  ipcManager.handle('launcher:kirikiri-touch', async (_, gameId, expectedPath) => {
    const launcher = await GameDBManager.getGameLocalValue(gameId, 'launcher')
    if (launcher?.mode !== 'file' || launcher.fileConfig?.path !== expectedPath) return null
    return inspectKirikiriTouch(launcher.fileConfig.path, launcher.fileConfig.args)
  })

  ipcManager.handle('launcher:select-preset', async (_, presetId: string, gameId: string) => {
    return await launcherPreset(presetId, gameId)
  })

  ipcManager.on('launcher:start-game', async (event, gameId, origin) => {
    if (origin !== 'stream') return launcher(gameId)
    const source = BrowserWindow.fromWebContents(event.sender)
    const stream = streamSession.signal
    if (!stream || !source || !isBigPictureWindow(source)) {
      ipcManager.send('game:launch-failed', gameId, true)
      return
    }
    await launcher(gameId, stream)
  })
}

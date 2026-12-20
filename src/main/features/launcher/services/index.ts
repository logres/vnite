import type { LauncherPresetApplyResult } from '@appTypes/models'
import { BrowserWindow } from 'electron'
import log from 'electron-log/main.js'
import { ConfigDBManager, GameDBManager } from '~/core/database'
import { eventBus } from '~/core/events'
import { hasGameSession } from '~/features/monitor'
import { isBigPictureWindow } from '~/features/system/services/bigPictureWindow'
import { ipcManager } from '~/core/ipc'
import { delay } from '~/utils'
import { fileLauncher, scriptLauncher, urlLauncher } from './launcher'
import { applyLauncherPreset } from './preset'

export async function launcherPreset(
  presetId: string,
  gameId: string
): Promise<LauncherPresetApplyResult> {
  try {
    return await applyLauncherPreset(presetId, gameId)
  } catch (error) {
    log.error(`[Launcher] Failed to set preset for ${gameId}`, error)
    throw error
  }
}

export async function launcher(gameId: string): Promise<void> {
  try {
    const mode = await GameDBManager.getGameLocalValue(gameId, 'launcher.mode')
    const mainWindow = BrowserWindow.getAllWindows()[0]
    // The full-screen illustration stays behind the game, including splash
    // screens and the gap before a windowed game is scaled. Never put it on top.
    const fromBigPicture = mainWindow && isBigPictureWindow(mainWindow)
    const hideWindowAfterGameStart = await ConfigDBManager.getConfigValue(
      'general.hideWindowAfterGameStart'
    )

    if (mode === 'file') {
      await fileLauncher(gameId)
    } else if (mode === 'url') {
      await urlLauncher(gameId)
    } else if (mode === 'script') {
      await scriptLauncher(gameId)
    }
    if (hideWindowAfterGameStart && mainWindow && !fromBigPicture) {
      await delay(1000) // Delay to improve user experience
      // A short-lived game may have already exited and restored the window.
      if (hasGameSession(gameId) && !mainWindow.isDestroyed() && !isBigPictureWindow(mainWindow))
        mainWindow.hide()
    }
    // Emit event after launching the game
    eventBus.emit(
      'game:launched',
      {
        gameId,
        launchMode: mode,
        launchConfig: await GameDBManager.getGameLocalValue(gameId, `launcher.${mode}Config`)
      },
      { source: 'launcher' }
    )
    log.info(`[Launcher] Launched game ${gameId}`)
  } catch (error) {
    ipcManager.send('game:launch-failed', gameId)
    log.error(`[Launcher] Failed to launch game ${gameId}`, error)
  }
}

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

// URL handlers, regular controls and Big Picture can race before the
// monitor knows about the first process. Claim the game before any await.
const launching = new Set<string>()

export async function launcher(gameId: string, stream?: AbortSignal): Promise<void> {
  if (launching.has(gameId) || hasGameSession(gameId)) return
  launching.add(gameId)
  const skip = (): boolean => !!stream?.aborted || hasGameSession(gameId)
  try {
    const mode = await GameDBManager.getGameLocalValue(gameId, 'launcher.mode')
    const windows = BrowserWindow.getAllWindows()
    const mainWindow = windows.find(isBigPictureWindow) ?? windows[0]
    // The full-screen illustration stays behind the game, including splash
    // screens and the gap before a windowed game is scaled. Never put it on top.
    const fromBigPicture = mainWindow && isBigPictureWindow(mainWindow)
    const hideWindowAfterGameStart = await ConfigDBManager.getConfigValue(
      'general.hideWindowAfterGameStart'
    )

    let launched: boolean
    if (mode === 'file') {
      launched = await fileLauncher(gameId, !!stream, skip)
    } else if (mode === 'url') {
      launched = await urlLauncher(gameId, skip)
    } else if (mode === 'script') {
      launched = await scriptLauncher(gameId, skip)
    } else throw new Error('Unknown launch mode')
    if (!launched) {
      if (stream?.aborted && !hasGameSession(gameId))
        ipcManager.send('game:launch-failed', gameId, true)
      return
    }
    if (hideWindowAfterGameStart && mainWindow && !fromBigPicture) {
      // Do not hold the launch lock for the desktop's delayed hide. A
      // short-lived game can exit and be started again during that second.
      void delay(1000)
        .then(() => {
          if (
            hasGameSession(gameId) &&
            !mainWindow.isDestroyed() &&
            !isBigPictureWindow(mainWindow)
          )
            mainWindow.hide()
        })
        .catch((error) => log.warn('[Launcher] Could not hide the window', error))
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
    if (!hasGameSession(gameId)) ipcManager.send('game:launch-failed', gameId)
    log.error(`[Launcher] Failed to launch game ${gameId}`, error)
  } finally {
    launching.delete(gameId)
  }
}

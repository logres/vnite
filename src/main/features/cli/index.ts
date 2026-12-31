import { app } from 'electron'
import log from 'electron-log/main'
import { DEFAULT_CONFIG_LOCAL_VALUES } from '@appTypes/models'
import { searchLibrary } from '@appUtils'
import { baseDBManager, ConfigDBManager, GameDBManager } from '~/core/database'
import { ipcManager } from '~/core/ipc'
import { mainWindow } from '~/index'
import { GameScannerManager } from '../adder'
import { localThemes } from '../adder/services/localTheme'
import { runArtwork } from './artwork'
import { previewFrames } from './frameSheet'
import { frameArtwork, framesFile } from '../system/services/artworkFrames'
import { runCli } from './commands'
import { listenCli } from './transport'

export async function setupCli(): Promise<void> {
  if (process.platform !== 'win32') return
  // A development instance must never replace the installed app's session.
  const root = app.isPackaged ? process.env.LOCALAPPDATA : app.getPath('userData')
  if (!root) return
  try {
    const close = await listenCli(root, (args) =>
      runCli(args, {
        version: app.getVersion(),
        scanner: GameScannerManager,
        settings: async () =>
          (await ConfigDBManager.getAllConfigLocal()).game?.scanner ??
          DEFAULT_CONFIG_LOCAL_VALUES.game.scanner,
        games: async (query) => {
          const [games, local] = await Promise.all([
            GameDBManager.getAllGames(),
            GameDBManager.getAllGamesLocal()
          ])
          const ids = searchLibrary(query ?? '', Object.keys(games), (id) => games[id].metadata)
          return ids.map((id) => ({ game: games[id], local: local[id] }))
        },
        localThemes,
        artwork: (request, games) => {
          if (request.command === 'art frame') {
            return frameArtwork(
              framesFile(app.getPath('userData')),
              games[0],
              request,
              (frames) => {
                if (mainWindow && !mainWindow.isDestroyed())
                  ipcManager.sendTo(mainWindow.webContents, 'window:artwork-frames-changed', frames)
              },
              async (next) =>
                previewFrames(await GameDBManager.getGameImage(games[0]._id, 'background'), next)
            )
          }
          return runArtwork(request, games, {
            read: (id, kind) => GameDBManager.getGameImage(id, kind),
            write: (id, kind, data, revision) =>
              GameDBManager.storeGameWebP(id, kind, data, revision)
          })
        },
        bind: (snapshot, file) =>
          baseDBManager.setIfUnchanged('game-local', snapshot, 'path.bgmAudio', file)
      })
    )
    app.once('will-quit', close)
  } catch (error) {
    log.warn('[CLI] Local commands unavailable', error)
  }
}

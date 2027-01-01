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
import { describe, runCli, type Entry } from './commands'
import { openReview, type LibraryReview } from './review'
import { listenCli } from './transport'

async function libraryEntries(query?: string, id?: string): Promise<Entry[]> {
  if (id) {
    if (id.startsWith('_')) return []
    const [game, local] = await Promise.all([
      GameDBManager.getExistingGame(id),
      GameDBManager.getExistingGameLocal(id)
    ])
    return game ? [{ game, local: local ?? undefined }] : []
  }
  const [games, local] = await Promise.all([
    GameDBManager.getAllGames(),
    GameDBManager.getAllGamesLocal()
  ])
  const ids = searchLibrary(query ?? '', Object.keys(games), (id) => games[id].metadata)
  return ids.map((id) => ({ game: games[id], local: local[id] }))
}

export async function prepareReview(): Promise<LibraryReview | undefined> {
  if (process.platform !== 'win32') return
  try {
    return await openReview(
      app.getPath('userData'),
      (id) => libraryEntries(undefined, id),
      describe
    )
  } catch (error) {
    log.warn('[CLI] Library review unavailable', error)
    return
  }
}

export async function setupCli(review?: LibraryReview): Promise<void> {
  if (process.platform !== 'win32') return
  // A development instance must never replace the installed app's session.
  const root = app.isPackaged ? process.env.LOCALAPPDATA : app.getPath('userData')
  if (!root) return
  try {
    const close = await listenCli(root, (args) =>
      runCli(args, {
        version: app.getVersion(),
        review,
        scanner: GameScannerManager,
        settings: async () =>
          (await ConfigDBManager.getAllConfigLocal()).game?.scanner ??
          DEFAULT_CONFIG_LOCAL_VALUES.game.scanner,
        games: libraryEntries,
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

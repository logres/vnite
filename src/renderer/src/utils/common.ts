import { generateUUID } from '@appUtils'
import { NavigateFn } from '@tanstack/react-router'
import { Element, HTMLReactParserOptions } from 'html-react-parser'
import i18next from 'i18next'
import { toast } from 'sonner'
import { ipcManager } from '~/app/ipc'
import { usePositionButtonStore } from '~/components/Librarybar/PositionButton'
import { useRunningGames } from '~/pages/Library/store'
import { getGameLocalStore, getGameStore } from '~/stores/game'

function encodeAttachmentPath(value: string): string {
  return value.split('/').map(encodeURIComponent).join('/')
}

export function createAttachmentUrl(
  dbName: string,
  docId: string,
  attachmentId: string,
  cacheKey: string | number = Date.now()
): string {
  const encodedDbName = encodeURIComponent(dbName)
  const encodedDocId = encodeURIComponent(docId)
  const encodedAttachmentId = encodeAttachmentPath(attachmentId)
  return `attachment://${encodedDbName}/${encodedDocId}/${encodedAttachmentId}?t=${encodeURIComponent(cacheKey)}`
}

export function changeFontFamily(
  fontFamily: string | null,
  defaultFallback: string = 'system-ui'
): void {
  if (!fontFamily) {
    document.documentElement.style.setProperty('--font-current', `"${defaultFallback}"`)
    return
  }
  document.documentElement.style.setProperty('--font-current', `"${fontFamily}"`)
}

export function changeFontSize(fontSize: number): void {
  document.documentElement.style.setProperty('--text-xs', `${fontSize * 0.75}rem`)
  document.documentElement.style.setProperty('--text-sm', `${fontSize * 0.875}rem`)
  document.documentElement.style.setProperty('--text-base', `${fontSize}rem`)
  document.documentElement.style.setProperty('--text-lg', `${fontSize * 1.125}rem`)
  document.documentElement.style.setProperty('--text-xl', `${fontSize * 1.25}rem`)
  document.documentElement.style.setProperty('--text-2xl', `${fontSize * 1.5}rem`)
  document.documentElement.style.setProperty('--text-3xl', `${fontSize * 1.875}rem`)
  document.documentElement.style.setProperty('--text-4xl', `${fontSize * 2.25}rem`)
  document.documentElement.style.setProperty('--text-5xl', `${fontSize * 3}rem`)
  document.documentElement.style.setProperty('--text-6xl', `${fontSize * 3.75}rem`)
  document.documentElement.style.setProperty('--text-7xl', `${fontSize * 4.5}rem`)
  document.documentElement.style.setProperty('--text-8xl', `${fontSize * 6}rem`)
  document.documentElement.style.setProperty('--text-9xl', `${fontSize * 8}rem`)
}

export function changeFontWeight(fontWeight: number): void {
  document.documentElement.style.setProperty(
    '--font-weight-thin',
    `${((fontWeight * 1) / 4).toFixed(0)}`
  )
  document.documentElement.style.setProperty(
    '--font-weight-extralight',
    `${((fontWeight * 2) / 4).toFixed(0)}`
  )
  document.documentElement.style.setProperty(
    '--font-weight-light',
    `${((fontWeight * 3) / 4).toFixed(0)}`
  )
  document.documentElement.style.setProperty('--font-weight-normal', fontWeight.toString())
  document.documentElement.style.setProperty(
    '--font-weight-medium',
    `${((fontWeight * 5) / 4).toFixed(0)}`
  )
  document.documentElement.style.setProperty(
    '--font-weight-semibold',
    `${((fontWeight * 6) / 4).toFixed(0)}`
  )
  document.documentElement.style.setProperty(
    '--font-weight-bold',
    `${((fontWeight * 7) / 4).toFixed(0)}`
  )
  document.documentElement.style.setProperty(
    '--font-weight-extrabold',
    `${((fontWeight * 8) / 4).toFixed(0)}`
  )
  document.documentElement.style.setProperty(
    '--font-weight-black',
    `${((fontWeight * 9) / 4).toFixed(0)}`
  )
}

export function navigateToGame(navigate: NavigateFn, gameId: string, groupId = 'all'): void {
  const setLazyloadMark = usePositionButtonStore.getState().setLazyloadMark
  navigate({
    to: '/library/games/$gameId/$groupId',
    params: { gameId, groupId: encodeURIComponent(groupId) }
  })
  scrollToElement({
    selector: `[data-game-id="${gameId}"][data-group-id="${encodeURIComponent(groupId)}"]`
  })
  setTimeout(() => {
    setLazyloadMark(generateUUID())
  }, 100)
}

export async function checkAttachment(
  dbName: string,
  docId: string,
  attachmentId: string
): Promise<boolean> {
  return await ipcManager.invoke('db:check-attachment', dbName, docId, attachmentId)
}

export function copyWithToast(content: string): void {
  if (!content) return

  navigator.clipboard
    .writeText(content)
    .then(() => {
      toast.success(i18next.t('utils:clipboard.copied'), { duration: 1000 })
    })
    .catch((error) => {
      toast.error(i18next.t('utils:clipboard.copyError', { error }))
    })
}

export const HTMLParserOptions: HTMLReactParserOptions = {
  replace: (domNode) => {
    if (domNode instanceof Element && domNode.name === 'a') {
      // Make sure the link opens in a new tab
      domNode.attribs.target = '_blank'
      // Add rel="noopener noreferrer" for added security
      domNode.attribs.rel = 'noopener noreferrer'
    }
  }
}

/**
 * Scroll to a specific element on the page
 * @param options Scrolling options
 */
export function scrollToElement(options: {
  selector?: string
  behavior?: ScrollBehavior
  block?: ScrollLogicalPosition
}): void {
  const { selector, behavior = 'instant', block = 'center' } = options

  // If there's no valid selector, return
  if (!selector) return

  // Find and scroll to the element
  const element = document.querySelector(selector)
  if (element) {
    element.scrollIntoView({
      behavior,
      block
    })
  }
}

export function stopGame(gameId: string): void {
  toast.promise(window.electron.ipcRenderer.invoke(`stop-game-${gameId}`, gameId), {
    loading: i18next.t('utils:game.stopping.loading'),
    success: i18next.t('utils:game.stopping.success'),
    error: (err) => i18next.t('utils:game.stopping.error', { message: err.message })
  })
}

const startingGames = new Set<string>()
type PictureLaunch = { streamEntry: boolean; signal: AbortSignal; path: string }

export async function startGame(
  gameId: string,
  {
    navigate,
    groupId = 'all',
    picture
  }: { navigate?: NavigateFn; groupId?: string; picture?: PictureLaunch } = {}
): Promise<void> {
  // Navigate to the game details page
  if (navigate) {
    navigate({
      to: '/library/games/$gameId/$groupId',
      params: { gameId, groupId: encodeURIComponent(groupId) }
    })
  }

  // A second click/URL must not re-run an automatic save restore either.
  if (startingGames.has(gameId) || useRunningGames.getState().runningGames.includes(gameId)) return
  startingGames.add(gameId)
  try {
    await prepareLaunch(gameId, picture)
  } finally {
    startingGames.delete(gameId)
  }
}

async function prepareLaunch(gameId: string, picture?: PictureLaunch): Promise<void> {
  const gameLocalStore = getGameLocalStore(gameId)
  const gameStore = getGameStore(gameId)
  const setGameLocalValue = gameLocalStore.getState().setValue
  const getGameLocalValue = gameLocalStore.getState().getValue
  const getGameValue = gameStore.getState().getValue

  const gamePath = getGameLocalValue('path.gamePath')
  // The shelf has just verified this path. Never open a desktop file picker
  // on a disconnected display or launch a path changed during the handoff.
  if (picture && (picture.signal.aborted || picture.path !== gamePath)) return
  const gamePathExists =
    picture || (await ipcManager.invoke('system:check-if-path-exist', [gamePath]))[0]

  if (!gamePathExists) {
    if (gamePath === '') toast.warning(i18next.t('utils:game.starting.pathRequired'))
    else toast.warning(i18next.t('utils:game.starting.pathInvalid'))

    const filePath = await ipcManager.invoke(
      'system:select-path-dialog',
      ['openFile'],
      undefined,
      getGameLocalValue('utils.markPath')
    )
    if (!filePath) {
      return
    }

    await setGameLocalValue('path.gamePath', filePath)

    const isIconAccessible = await ipcManager.invoke(
      'db:check-attachment',
      'game',
      gameId,
      'images/icon.webp'
    )
    if (!isIconAccessible) {
      await ipcManager.invoke('game:save-icon-by-file', gameId, filePath)
    }

    toast.promise(
      async () => {
        await ipcManager.invoke('launcher:select-preset', 'default', gameId)
      },
      {
        loading: i18next.t('utils:game.starting.configuringLauncher'),
        success: i18next.t('utils:game.starting.configSuccess'),
        error: (error) => i18next.t('utils:game.starting.configError', { message: error })
      }
    )
    return
  }

  const autoRestoreSave = getGameValue('save.autoRestoreSave')
  if (autoRestoreSave) {
    const active = await ipcManager.invoke('monitor:active-games')
    if (
      picture?.signal.aborted ||
      active?.includes(gameId) ||
      useRunningGames.getState().runningGames.includes(gameId)
    )
      return
    const saveList = getGameValue('save.saveList')
    const latestSaveId = Object.entries(saveList).reduce(
      (latest, [saveId, save]) => {
        const ts = new Date(save.date).getTime()
        if (Number.isNaN(ts)) return latest

        if (!latest || ts > latest.ts) {
          return { saveId, ts }
        }
        return latest
      },
      null as null | { saveId: string; ts: number }
    )?.saveId

    if (latestSaveId) {
      const promise = ipcManager.invoke('game:restore-save', gameId, latestSaveId, true)

      toast.promise(promise, {
        loading: i18next.t('game:detail.save.notifications.switchLoading'),
        success: i18next.t('game:detail.save.notifications.switchSuccess'),
        error: (err) =>
          i18next.t('game:detail.save.notifications.switchError', { message: err.message })
      })

      await promise.catch(() => {})
    }
  }

  if (picture && (picture.signal.aborted || getGameLocalValue('path.gamePath') !== gamePath)) return
  const launcher = getGameLocalValue('launcher')
  const config = launcher[`${launcher.mode}Config`]
  const valid =
    (launcher.mode === 'file' && launcher.fileConfig.path) ||
    (launcher.mode === 'script' &&
      launcher.scriptConfig.command &&
      launcher.scriptConfig.workingDirectory) ||
    (launcher.mode === 'url' && launcher.urlConfig.url)
  if (!valid || !config?.monitorMode || !config.monitorPath) {
    toast.error(i18next.t('utils:game.starting.runtimeError'))
    return
  }

  const { runningGames, setRunningGames } = useRunningGames.getState()
  if (runningGames.includes(gameId)) return
  ipcManager.send('launcher:start-game', gameId, picture?.streamEntry ? 'stream' : undefined)
  setRunningGames([...runningGames, gameId])
}

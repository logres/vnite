import { NSFWBlurLevel } from '@appTypes/models'
import { useMatch } from '@tanstack/react-router'
import { TvMinimalPlay } from 'lucide-react'
import { Button } from '@ui/button'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { ipcManager } from '~/app/ipc'
import { useConfigState } from '~/hooks'
import { useRunningGames } from '~/pages/Library/store'
import {
  getGameStore,
  useGameCollectionStore,
  sortGames,
  useGameRegistry,
  useVisibleGameIds
} from '~/stores/game'
import { useGamePathStore } from '~/stores/game/gamePathStore'
import { usePictureTransition } from './usePictureTransition'
import { useIdlePreview, useWindowVisible } from './useIdlePreview'
import { startGame } from '~/utils'
import {
  buildShelves,
  columns,
  entryGame,
  pageSize,
  shelfCovers,
  navigate,
  pickCover,
  resolveFocus,
  switchShelf,
  type Focus,
  type Move
} from './navigation'
import type { BigPictureAction } from './input'
import { acceptsAction, type PicturePhase } from './transition'
import { useController } from './useController'
import { Backdrop, GameArtwork, WarmArtwork } from './GameArtwork'
import { GameWordmark } from './GameWordmark'
import { useArtworkFrames } from './useArtworkFrames'
import { useGallery } from './useGallery'
import { ThemePreview } from './ThemePreview'
import { navigationCue } from './navigationSound'
import { useNavigationSounds } from './useNavigationSounds'
import { useShelfMotion } from './useShelfMotion'
import { useTouchNavigation } from './useTouchNavigation'
import './style.css'
import './transition.css'

type Handler = (action: Exclude<BigPictureAction, 'menu'>) => boolean

export function BigPictureButton(): React.JSX.Element {
  const { t } = useTranslation('game')
  const { panel, phase, mounted, streamEntry, toggle, close } = usePictureTransition()
  const desktopGame =
    useMatch({
      from: '/library/games/$gameId/$groupId',
      shouldThrow: false,
      select: (match) => match.params.gameId
    }) ?? ''
  const windowVisible = useWindowVisible()
  const prepared = useIdlePreview(windowVisible && !mounted, desktopGame)
  const handler = useRef<Handler | null>(null)
  const connected = useController(mounted, (action) => {
    if (action === 'menu') toggle()
    else if (acceptsAction(phase, action)) return handler.current?.(action) ?? false
    else if (action === 'escape' || action === 'back') close()
    return true
  })

  return (
    <>
      <Button
        variant="thirdary"
        size="icon"
        className="h-[32px] w-[32px] non-draggable hover:text-primary"
        title={t('bigPicture.open') + ' (F11)'}
        aria-label={t('bigPicture.open')}
        aria-keyshortcuts="F11"
        onClick={toggle}
      >
        <TvMinimalPlay className="size-[18px]" aria-hidden="true" />
      </Button>
      {(mounted || prepared) &&
        createPortal(
          <BigPicture
            desktopGame={desktopGame}
            streamEntry={streamEntry}
            windowVisible={windowVisible}
            panel={panel}
            phase={phase}
            handler={handler}
            connected={connected}
            close={close}
          />,
          document.body
        )}
    </>
  )
}

function Clock({
  gallery,
  paused,
  onPause
}: {
  gallery?: boolean
  paused?: boolean
  onPause?: () => void
}): React.JSX.Element {
  const [date, setDate] = useState(() => new Date())
  const { t, i18n } = useTranslation('game')
  useEffect(() => {
    const timer = setInterval(() => setDate(new Date()), 10000)
    return () => clearInterval(timer)
  }, [])
  const time = (
    <time className="bp-clock">
      {date.toLocaleTimeString(i18n.language, {
        hour: '2-digit',
        minute: '2-digit',
        hour12: false
      })}
    </time>
  )
  if (!gallery) return time
  const label = t(paused ? 'bigPicture.resumeGallery' : 'bigPicture.pauseGallery')
  const day = date.toLocaleDateString(i18n.language, { month: 'short', day: 'numeric' })
  const weekday = date.toLocaleDateString(i18n.language, { weekday: 'short' })
  return (
    <button
      type="button"
      className="bp-gallery-clock"
      aria-pressed={paused}
      aria-label={onPause ? label : undefined}
      title={onPause ? label + ' (X)' : undefined}
      aria-keyshortcuts={onPause ? 'X' : undefined}
      disabled={!onPause}
      onClick={onPause}
    >
      {onPause && <span className={paused ? 'icon-[mdi--play]' : 'icon-[mdi--pause]'} />}
      {time}
      <time className="bp-date">
        {day}&ensp;{weekday}
      </time>
    </button>
  )
}

function BigPicture({
  desktopGame,
  streamEntry,
  windowVisible,
  phase,
  panel,
  handler,
  connected,
  close
}: {
  desktopGame: string
  streamEntry: boolean
  windowVisible: boolean
  phase: PicturePhase
  panel: React.RefObject<HTMLDivElement | null>
  handler: React.MutableRefObject<Handler | null>
  connected: boolean
  close: () => void
}): React.JSX.Element {
  const { t } = useTranslation('game')
  const ids = useVisibleGameIds()
  const meta = useGameRegistry((s) => s.gameMetaIndex)
  const loaded = useGameRegistry((s) => s.gamesLoaded)
  const paths = useGamePathStore((s) => s.paths)
  const [sort] = useConfigState('game.showcase.sort')
  const [privacy] = useConfigState('appearances.nsfwBlurLevel')
  const idle = phase === 'desktop'
  const [shelfAnchor, setShelfAnchor] = useState<string>()
  const firstClick = useRef<HTMLButtonElement | null>(null)
  const collections = useGameCollectionStore((s) => s.documents)
  const [poster, setPoster] = useState(
    () => localStorage.getItem('bigPicture.fullBleedView') === 'poster'
  )
  const [hover, setHover] = useState('')
  const [muted, setMuted] = useState(() => localStorage.getItem('bigPicture.muted') === '1')
  const runningGames = useRunningGames((s) => s.runningGames)
  const monitorReady = useRunningGames((s) => s.initialized)
  const entryPending = useRef(true)
  const anyRunning = runningGames.length > 0
  function toggleMusic(): void {
    localStorage.setItem('bigPicture.muted', muted ? '0' : '1')
    setMuted(!muted)
  }
  const [clean, setClean] = useState(false)
  const [pending, setPending] = useState(false)
  const [launchId, setLaunchId] = useState('')
  const launching = useRef<AbortController | null>(null)
  useLayoutEffect(() => {
    if (phase !== 'open') return
    return () => launching.current?.abort()
  }, [phase])
  const shelves = useMemo(() => {
    const local = ids.filter((id) => {
      const file = meta[id]?.gamePath
      return file && paths[file]?.valid
    })
    return buildShelves(
      sortGames(sort, local),
      Object.values(collections),
      (key) => ({
        playTime: getGameStore(key).getState().getValue('record.playTime'),
        lastRunDate: meta[key].lastRunDate,
        hideFromRecentGames: meta[key].hideFromRecentGames
      }),
      {
        all: t('bigPicture.all'),
        recent: t('bigPicture.recent'),
        frequent: t('bigPicture.frequent')
      }
    )
  }, [collections, ids, meta, paths, sort, t])
  const [focus, setFocus] = useState<Focus>(() => ({
    id: entryGame(
      desktopGame,
      streamEntry,
      runningGames,
      (key) => shelves[0].ids.includes(key) && !meta[key]?.hideFromRecentGames
    )
  }))
  const { id, shelf, index } = resolveFocus(focus, shelves)
  const library = !!focus.library
  const strip = useShelfMotion(id, library || phase !== 'open')
  const running = runningGames.includes(id)
  // Only a launch from this shelf owns the transition. A failed launch and
  // game:exiting both remove the running id, revealing the controls immediately.
  const handingOff = phase === 'open' && !!launchId && launchId === id && (pending || running)
  useLayoutEffect(() => {
    if (launchId && !handingOff) setLaunchId('')
  }, [handingOff, launchId])
  const page = Math.floor(index / pageSize)
  const pages = Math.ceil(shelf.ids.length / pageSize)
  const visible = library
    ? shelf.ids.slice(page * pageSize, (page + 1) * pageSize)
    : shelfCovers(shelf.ids, index, shelfAnchor)
  // Preserve the last slide during the F11 exit animation. Only a visible,
  // fully open window should be able to advance to another picture.
  const gallery = useGallery(
    !idle && !library && !clean && !pending && !anyRunning && !handingOff,
    phase === 'open' && windowVisible,
    shelf.ids,
    meta
  )
  const slide = gallery.slide
  const sceneId = slide?.id ?? id
  const previewId = slide?.id ?? (!clean && hover && visible.includes(hover) ? hover : id)
  const audioAvailable = windowVisible && !anyRunning
  const sounds = useNavigationSounds(
    audioAvailable,
    phase,
    muted,
    !slide && previewId !== id && !pending ? previewId : ''
  )
  const cursor = useRef(focus)
  useLayoutEffect(() => {
    cursor.current = focus
  }, [focus])

  function title(key: string): string {
    return meta[key].nsfw && privacy >= NSFWBlurLevel.BlurImageAndTitle
      ? t('bigPicture.private')
      : meta[key].name
  }
  function hideArt(key: string): boolean {
    return !!meta[key].nsfw && privacy >= NSFWBlurLevel.BlurImage
  }
  function select(next: Focus, action: Move | 'page'): void {
    if (launching.current || handingOff || next === cursor.current) return
    entryPending.current = false
    // A cancelled grid visit should leave every cover where it was.
    if (!next.library && action !== 'back')
      setShelfAnchor(!library && action === 'confirm' ? visible[0] : undefined)
    setHover('')
    // A burst can arrive before React commits the previous input. Keep sound
    // tied to accepted moves, never to rerenders, sorting or restored focus.
    const cue = navigationCue(cursor.current, next, action)
    cursor.current = next
    setFocus(next)
    if (cue) sounds.play(cue)
    panel.current?.focus({ preventScroll: true })
  }
  function move(action: Move): void {
    select(navigate(cursor.current, shelves, action), action)
  }
  function changeGroup(direction: 'previous' | 'next'): void {
    if (shelves.length > 1) select(switchShelf(cursor.current, shelves, direction), direction)
  }
  function choose(key: string): void {
    select(pickCover(cursor.current, key), 'confirm')
  }
  function openCover(key: string): void {
    if (phase === 'open' && !library && !clean && key === id) void launch()
  }
  function changePage(delta: number): void {
    const next = (page + delta + pages) % pages
    const target = Math.min(next * pageSize + (index % pageSize), shelf.ids.length - 1)
    select({ ...focus, id: shelf.ids[target] }, 'page')
  }
  useLayoutEffect(() => {
    if (idle) return
    const previous = document.activeElement
    const root = document.getElementById('root')!
    const inert = root.inert
    root.inert = true
    panel.current?.focus()
    return () => {
      root.inert = inert
      if (previous instanceof HTMLElement) previous.focus({ preventScroll: true })
    }
  }, [idle])
  useLayoutEffect(() => {
    // Sorting by last run time can move the active tile while a game is open.
    if (!idle && id !== focus.id) setFocus((prev) => ({ ...prev, id }))
  }, [id, focus.id, idle])

  // A prewarmed shelf may predate the stream, path checks or the initial
  // process snapshot. Resolve only once, and never move after user input.
  useLayoutEffect(() => {
    if (idle) {
      entryPending.current = true
      return
    }
    if (!streamEntry || !entryPending.current || !loaded || !monitorReady) return
    const target = entryGame(desktopGame, true, runningGames, (key) => {
      const path = meta[key]?.gamePath
      return (
        !!path &&
        ids.includes(key) &&
        !meta[key]?.hideFromRecentGames &&
        paths[path]?.valid !== false
      )
    })
    const path = meta[target]?.gamePath
    if (runningGames.includes(target) && path && paths[path]?.valid == null) return
    entryPending.current = false
    if (
      target !== id &&
      runningGames.includes(target) &&
      shelves[0].ids.includes(target) &&
      !meta[target]?.hideFromRecentGames
    )
      setFocus({ id: target })
  }, [
    idle,
    streamEntry,
    loaded,
    monitorReady,
    desktopGame,
    runningGames,
    meta,
    ids,
    paths,
    id,
    shelves
  ])

  async function launch(): Promise<void> {
    if (!id || handingOff || launching.current) return
    entryPending.current = false
    // A stale Resume click must not become a new launch if the game exits
    // between rendering the button and processing the input.
    let resuming = running || useRunningGames.getState().runningGames.includes(id)
    launching.current = new AbortController()
    const { signal } = launching.current
    setHover('')
    setPending(true)
    panel.current?.focus({ preventScroll: true })
    try {
      if (!resuming) {
        const active = await ipcManager.invoke('monitor:active-games')
        if (signal.aborted) return
        if (!active && streamEntry) {
          const { state } = await ipcManager.invoke('monitor:get-status')
          if (signal.aborted) return
          toast.info(
            t(
              state === 'unavailable'
                ? 'sidebar:monitorStatus.unavailable'
                : 'sidebar:monitorStatus.loading'
            ),
            { id: 'bp-monitor' }
          )
          return
        }
        resuming = !!active?.includes(id) || useRunningGames.getState().runningGames.includes(id)
      }
      if (resuming) {
        const restored = await ipcManager.invoke('monitor:resume-game', id)
        if (signal.aborted) return
        if (restored) setLaunchId(id)
        else toast.info(t('bigPicture.noWindow'), { id: 'bp-resume' })
        return
      }
      const path = meta[id].gamePath!
      const [valid] = await ipcManager.invoke('system:check-if-path-exist', [path])
      if (signal.aborted) return
      if (!valid) {
        useGamePathStore.getState().setValidity(path, false)
        toast.error(t('utils:game.starting.pathInvalid'))
        return
      }
      if (panel.current?.dataset.phase === 'open') {
        setLaunchId(id)
        sounds.play('launch')
        await startGame(id, { picture: { streamEntry, signal, path } })
      }
    } catch {
      if (signal.aborted) return
      if (resuming) toast.info(t('bigPicture.noWindow'), { id: 'bp-resume' })
      else toast.error(t('utils:notifications.gameLaunchFailed'))
    } finally {
      launching.current = null
      setPending(false)
    }
  }

  function leaveGallery(pick: boolean): void {
    gallery.close()
    if (pick && slide && slide.id !== id) choose(slide.id)
  }

  function toggleControls(): void {
    setHover('')
    sounds.play(clean ? 'section' : 'back')
    setClean(!clean)
  }

  const touch = useTouchNavigation(panel, phase === 'open' && !pending, {
    engage: () => {
      entryPending.current = false
      setHover('')
    },
    launch: library || handingOff || slide ? undefined : openCover,
    background: () => {
      if (slide) leaveGallery(true)
      else if (handingOff) setLaunchId('')
      else if (clean) toggleControls()
      else handle('back')
    },
    pick: (key) => {
      if (visible.includes(key)) choose(key)
    },
    swipe: (direction) => {
      if (!id || handingOff) return
      if (slide) {
        if (direction === 'left' || direction === 'right')
          gallery.step(direction === 'left' ? -1 : 1)
        return
      }
      if (direction === 'next' || direction === 'previous') {
        changeGroup(direction)
      } else if (library && pages > 1) {
        changePage(direction === 'right' ? 1 : -1)
      } else {
        move(direction)
      }
    }
  })

  function handle(action: Exclude<BigPictureAction, 'menu'>): boolean {
    if (launching.current) return false
    entryPending.current = false
    if (handingOff) {
      if (action === 'back' || action === 'escape') setLaunchId('')
      return false
    }
    panel.current?.focus({ preventScroll: true })
    if (action === 'music') toggleMusic()
    else if (action === 'effects') sounds.cycle()
    else if (action === 'gallery') {
      setHover('')
      if (slide) leaveGallery(false)
      else gallery.start(id)
      return true
    } else if (slide) {
      if (action === 'back' || action === 'escape') leaveGallery(false)
      else if (action === 'confirm') leaveGallery(true)
      else if (action === 'artwork') gallery.togglePause()
      else if (action === 'left' || action === 'previous') gallery.step(-1)
      else if (action === 'right' || action === 'next') gallery.step(1)
      return action === 'confirm' || action === 'back'
    } else if (action === 'artwork') {
      if (id && !library) {
        localStorage.setItem('bigPicture.fullBleedView', poster ? 'background' : 'poster')
        setPoster(!poster)
        sounds.play('section')
      }
    } else if (clean) {
      if (action === 'left' || action === 'right') move(action)
      else toggleControls()
    } else if (action === 'previousGroup' || action === 'nextGroup') {
      changeGroup(action === 'nextGroup' ? 'next' : 'previous')
    } else if (action === 'escape' || action === 'back') {
      if (library) move('back')
      else if (action === 'escape' || !id) close()
      else toggleControls()
    } else if (action === 'confirm' && !library) {
      void launch()
    } else {
      move(action)
      return !library && (action === 'library' || action === 'up')
    }
    return false
  }
  useLayoutEffect(() => {
    if (idle) return
    handler.current = handle
    return () => {
      handler.current = null
    }
  })
  function cover(key: string): React.JSX.Element {
    const name = title(key)
    const playing = runningGames.includes(key)
    return (
      <button
        key={key}
        type="button"
        className="bp-tile"
        data-game={key}
        aria-pressed={key === id}
        aria-label={playing ? name + ' · ' + t('bigPicture.running') : name}
        onPointerMove={(e) => {
          if (e.pointerType === 'mouse' && (e.movementX || e.movementY) && hover !== key)
            setHover(key)
        }}
        onPointerLeave={() => setHover((value) => (value === key ? '' : value))}
        onClick={(event) => {
          // Chromium can send a double click to the second target alone when
          // the layout changes. Only accept a pair on the same shelf button.
          const pair = event.detail === 2 && firstClick.current === event.currentTarget
          firstClick.current = !library && event.detail === 1 ? event.currentTarget : null
          if ((pair || event.detail === 0) && key === id && !library) openCover(key)
          else choose(key)
        }}
        disabled={pending}
      >
        <span className="bp-fallback">{name}</span>
        {!hideArt(key) && <GameArtwork id={key} mode="tile" />}
        {playing && (
          <span className="bp-running-mark" aria-hidden="true">
            <span className="icon-[mdi--play]" />
          </span>
        )}
      </button>
    )
  }
  function arrow(direction: 'left' | 'right'): React.JSX.Element {
    const label = t(direction === 'left' ? 'bigPicture.previous' : 'bigPicture.next')
    return (
      <button
        type="button"
        className="bp-arrow"
        aria-label={label}
        disabled={pending}
        onClick={() => move(direction)}
      >
        <span
          className={
            direction === 'left' ? 'icon-[mdi--chevron-left]' : 'icon-[mdi--chevron-right]'
          }
        />
      </button>
    )
  }
  function shoulder(next: boolean): React.JSX.Element {
    const label = t(next ? 'bigPicture.nextGroup' : 'bigPicture.previousGroup')
    const shortcut = library ? (next ? 'E' : 'Q') : next ? ']' : '['
    const button = library ? (next ? 'RB' : 'LB') : next ? 'RT' : 'LT'
    return (
      <button
        type="button"
        className="bp-shoulder"
        aria-label={label}
        title={label + ' (' + shortcut + ' / ' + button + ')'}
        aria-keyshortcuts={shortcut}
        onClick={() => changeGroup(next ? 'next' : 'previous')}
      >
        {touch || !connected ? (
          <span className={next ? 'icon-[mdi--chevron-right]' : 'icon-[mdi--chevron-left]'} />
        ) : (
          button
        )}
      </button>
    )
  }
  const showPoster = poster && !library && !slide
  const frameFor = useArtworkFrames()
  const scenery = !!sceneId && !library && !showPoster && !hideArt(sceneId)
  const embedded = scenery && !!frameFor(sceneId)?.hideLogo
  const warmIds = new Set(
    slide
      ? gallery.neighbor
        ? [gallery.neighbor]
        : []
      : (library ? [-1, 1, -columns, columns] : [-1, 1, 2])
          .map((delta) => shelf.ids[(index + delta + shelf.ids.length) % shelf.ids.length])
          .filter((key) => key && key !== id && !hideArt(key))
  )
  const galleryLabel = t('bigPicture.gallery')
  const effectsLabel = t(`bigPicture.effects.${sounds.level}`)
  const name = id ? title(sceneId) : ''
  const launchLabel = pending
    ? t('bigPicture.launching')
    : running
      ? t('bigPicture.resume')
      : t('bigPicture.play')
  return (
    <div
      ref={panel}
      hidden={idle}
      inert={idle}
      role={idle ? undefined : 'dialog'}
      aria-modal={idle ? undefined : true}
      aria-label={idle ? undefined : t('bigPicture.open')}
      className={idle ? 'bp-preload' : 'bp'}
      data-phase={phase}
      data-gallery={!!slide}
      data-automatic={slide?.automatic}
      tabIndex={-1}
      data-empty={!id}
      data-library={library}
      data-poster={showPoster}
      data-clean={clean}
      data-handoff={handingOff}
      data-touch={touch}
      onClick={(e) => {
        if (phase !== 'open' || pending) return
        if (slide && e.target === e.currentTarget) leaveGallery(true)
        else if (handingOff) setLaunchId('')
        else if (clean) toggleControls()
        else if (e.target === e.currentTarget) handle('back')
      }}
      onContextMenu={(e) => {
        e.preventDefault()
        if ((e.nativeEvent as PointerEvent).pointerType === 'touch') return
        if (phase === 'open') handle('back')
        else close()
      }}
      onWheel={(e) => {
        if (phase !== 'open' || !e.deltaY || pending) return
        if (library && pages > 1) changePage(e.deltaY > 0 ? 1 : -1)
      }}
    >
      <div className="bp-scene" aria-hidden="true">
        {sceneId && !hideArt(sceneId) && (
          <Backdrop
            id={sceneId}
            poster={showPoster}
            grid={library}
            frameFor={frameFor}
            allowPrevious={(key) =>
              slide
                ? gallery.order.includes(key)
                : ids.includes(key) && !!meta[key] && !hideArt(key)
            }
            active={phase === 'open' && windowVisible}
            slow={slide?.automatic}
          />
        )}
        <div className="bp-shade" />
        <div className="bp-veil" />
      </div>
      {phase === 'open' &&
        windowVisible &&
        !handingOff &&
        [...warmIds].map((key) => <WarmArtwork key={key} id={key} poster={showPoster} />)}
      <div className="bp-chrome" inert={clean || handingOff || phase !== 'open'}>
        <header className="bp-top">
          {!library && (
            <button
              type="button"
              className="bp-exit"
              aria-label={t('bigPicture.close')}
              title={t('bigPicture.close') + ' (F11)'}
              onClick={close}
            >
              <span className="icon-[mdi--fullscreen-exit]" />
            </button>
          )}
          {!idle && !library && (
            <button
              type="button"
              className="bp-effects"
              aria-label={effectsLabel}
              aria-keyshortcuts="S"
              title={effectsLabel + ' (S / L3)'}
              onClick={sounds.cycle}
            >
              <span
                className={
                  sounds.level === 'off'
                    ? 'icon-[mdi--volume-off]'
                    : sounds.level === 'soft'
                      ? 'icon-[mdi--volume-low]'
                      : 'icon-[mdi--volume-medium]'
                }
              />
            </button>
          )}
          {!idle && previewId && !hideArt(previewId) && (
            <ThemePreview
              id={previewId}
              muted={muted}
              toggle={toggleMusic}
              suspended={!audioAvailable || phase === 'covering' || pending}
              leaving={phase === 'hiding' || phase === 'revealing'}
              grid={library}
              gallery={slide && (slide.automatic ? 'automatic' : 'manual')}
            />
          )}
          {gallery.order.length > 0 && !slide && (
            <button
              type="button"
              className="bp-gallery"
              aria-label={galleryLabel}
              aria-keyshortcuts="P"
              title={galleryLabel + ' (P / View)'}
              onClick={() => handle('gallery')}
            >
              <span className="icon-[mdi--play-box-multiple-outline]" />
            </button>
          )}
          {!library && (
            <>
              {id && (
                <button
                  type="button"
                  className="bp-open"
                  aria-label={t('bigPicture.library')}
                  title={t('bigPicture.library') + ' (↑ / Y)'}
                  onClick={() => move('library')}
                  disabled={pending}
                >
                  <span className="bp-key">
                    {connected ? 'Y' : <span className="icon-[mdi--arrow-up]" />}
                  </span>
                  <span className="icon-[mdi--view-grid-outline]" />
                </button>
              )}
              {!idle && !slide && <Clock />}
            </>
          )}
        </header>
        {slide && (
          <Clock
            gallery
            paused={slide.paused}
            onPause={gallery.neighbor ? () => handle('artwork') : undefined}
          />
        )}
        {library && (
          <button
            type="button"
            className="bp-back"
            aria-label={t('bigPicture.back')}
            onClick={() => move('back')}
          >
            <span className="icon-[mdi--arrow-left]" />
          </button>
        )}
        {id ? (
          <section className="bp-info" data-embedded={embedded}>
            {scenery && !embedded && <GameWordmark id={sceneId} />}
            <h1 aria-live={slide ? 'off' : 'polite'}>
              {library || slide ? (
                name
              ) : (
                <button
                  type="button"
                  className="bp-launch"
                  aria-label={name + ' · ' + launchLabel}
                  title={launchLabel}
                  onClick={launch}
                  disabled={pending}
                >
                  <span className="bp-play" aria-hidden="true">
                    <span className={pending ? 'icon-[mdi--progress-clock]' : 'icon-[mdi--play]'} />
                  </span>
                  <span className="bp-launch-title">{name}</span>
                </button>
              )}
            </h1>
          </section>
        ) : (
          <div className="bp-empty">
            {!loaded ? t('showcase.loadingGames') : t('bigPicture.empty')}
          </div>
        )}
        {library ? (
          <section className="bp-panel" aria-label={t('bigPicture.library')}>
            <div className="bp-tabs">
              {shelves.length > 1 && shoulder(false)}
              <strong aria-live="polite">{shelf.name}</strong>
              {shelves.length > 1 && shoulder(true)}
            </div>
            <div className="bp-wall">{visible.map(cover)}</div>
            {pages > 1 && (
              <div className="bp-pages">
                <button
                  type="button"
                  aria-label={t('bigPicture.previousPage')}
                  onClick={() => changePage(-1)}
                >
                  <span className="icon-[mdi--chevron-up]" />
                </button>
                {page + 1} / {pages}
                <button
                  type="button"
                  aria-label={t('bigPicture.nextPage')}
                  onClick={() => changePage(1)}
                >
                  <span className="icon-[mdi--chevron-down]" />
                </button>
              </div>
            )}
          </section>
        ) : (
          id && (
            <section ref={strip} className="bp-shelf" aria-label={t('bigPicture.library')}>
              {shelves.length > 1 && (
                <div
                  className="bp-shelf-group"
                  data-quiet={!touch && !connected && shelf.key === 'all'}
                >
                  {shoulder(false)}
                  <span aria-live="polite">{shelf.name}</span>
                  {shoulder(true)}
                </div>
              )}
              {visible.length > 1 && arrow('left')}
              {visible.map(cover)}
              {visible.length > 1 && arrow('right')}
            </section>
          )
        )}
      </div>
    </div>
  )
}

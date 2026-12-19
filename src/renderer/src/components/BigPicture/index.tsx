import { NSFWBlurLevel } from '@appTypes/models'
import { Button } from '@ui/button'
import { GameImage } from '@ui/game-image'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { ipcManager } from '~/app/ipc'
import { useConfigState, useGameState } from '~/hooks'
import { useRunningGames } from '~/pages/Library/store'
import { getRecentGameIds, sortGames, useGameRegistry, useVisibleGameIds } from '~/stores/game'
import { useGamePathStore } from '~/stores/game/gamePathStore'
import { useBackupStore } from '~/stores/utils'
import { startGame } from '~/utils'
import { sampleArtwork, corners, type Corner } from './artwork'
import type { BigPictureAction } from './input'
import { useController } from './useController'
import { GameArtwork } from './GameArtwork'
import './style.css'

type Handler = (action: BigPictureAction) => void

export function BigPictureButton(): React.JSX.Element {
  const { t } = useTranslation('game')
  const [open, setOpen] = useState(false)
  const busy = useRef(false)
  const handler = useRef<Handler | null>(null)

  async function toggle(): Promise<void> {
    if (busy.current || useBackupStore.getState().isBackingUp) return
    busy.current = true
    try {
      await ipcManager.invoke('window:big-picture', !open)
      setOpen(!open)
    } catch {
      toast.error(t('bigPicture.windowError'))
    } finally {
      busy.current = false
    }
  }

  useEffect(() => ipcManager.on('window:big-picture-exited', () => setOpen(false)), [])
  const connected = useController(open, (action) => {
    if (action === 'menu') void toggle()
    else handler.current?.(action)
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
        <span className="icon-[mdi--gamepad-variant-outline] w-5 h-5" />
      </Button>
      {open &&
        createPortal(
          <BigPicture handler={handler} connected={connected} close={toggle} />,
          document.body
        )}
    </>
  )
}

function Clock(): React.JSX.Element {
  const [date, setDate] = useState(() => new Date())
  const { i18n } = useTranslation()
  useEffect(() => {
    const timer = setInterval(() => setDate(new Date()), 10000)
    return () => clearInterval(timer)
  }, [])
  return (
    <div className="bp-clock">
      <time>
        {date.toLocaleTimeString(i18n.language, {
          hour: '2-digit',
          minute: '2-digit',
          hour12: false
        })}
      </time>
      <span>
        {date.toLocaleDateString(i18n.language, {
          month: 'short',
          day: 'numeric',
          weekday: 'short'
        })}
      </span>
    </div>
  )
}

function GameInfo({
  id,
  title,
  hidden,
  showArt
}: {
  id: string
  title: string
  hidden: boolean
  showArt: boolean
}): React.JSX.Element {
  const { t } = useTranslation('game')
  const [playTime] = useGameState(id, 'record.playTime')
  const [developers] = useGameState(id, 'metadata.developers')
  const [release] = useGameState(id, 'metadata.releaseDate')
  return (
    <>
      <h1>
        {showArt && (
          <GameImage
            gameId={id}
            type="logo"
            className="bp-logo"
            fit="contain"
            alt=""
            fallback={null}
          />
        )}
        <span>{title}</span>
      </h1>
      <div className="bp-meta">
        {!hidden && developers?.[0] && <span>{developers[0]}</span>}
        {!hidden && /^\d{4}/.test(release) && <span>{release.slice(0, 4)}</span>}
        <span>{playTime ? t('bigPicture.played', { time: playTime }) : t('bigPicture.new')}</span>
      </div>
    </>
  )
}

const PAGE = 5
function BigPicture({
  handler,
  connected,
  close
}: {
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
  const [recent, setRecent] = useState(false)
  const [selected, select] = useState('')
  const [poster, setPoster] = useState(
    () => localStorage.getItem('bigPicture.fullBleedView') === 'poster'
  )
  const [clean, setClean] = useState(false)
  const [brandedId, setBrandedId] = useState('')
  const [control, setControl] = useState(-1)
  const [corner, setCorner] = useState<Corner>()
  const [accent, setAccent] = useState('#91ddf8')
  const [pending, setPending] = useState(false)
  const launching = useRef(false)
  const panel = useRef<HTMLDivElement>(null)
  const [games, recentGames] = useMemo(() => {
    const local = ids.filter((id) => {
      const file = meta[id]?.gamePath
      return file && paths[file]?.valid
    })
    return [sortGames(sort, local), getRecentGameIds(local.length, local)]
  }, [ids, meta, paths, sort])
  const list = recent ? recentGames : games
  const index = Math.max(0, list.indexOf(selected))
  const id = list[index]
  const running = useRunningGames((s) => s.runningGames.includes(id))
  const start = Math.max(0, Math.min(index - 2, list.length - PAGE))
  function hiddenTitle(key: string): boolean {
    return !!meta[key].nsfw && privacy >= NSFWBlurLevel.BlurImageAndTitle
  }
  function title(key: string): string {
    return hiddenTitle(key) ? t('bigPicture.private') : meta[key].name
  }
  function hideArt(key: string): boolean {
    return !!meta[key].nsfw && privacy >= NSFWBlurLevel.BlurImage
  }

  useLayoutEffect(() => {
    const previous = document.activeElement
    const root = document.getElementById('root')!
    const inert = root.inert
    root.inert = true
    panel.current?.focus()
    return () => {
      root.inert = inert
      if (previous instanceof HTMLElement) previous.focus({ preventScroll: true })
    }
  }, [])
  useLayoutEffect(() => {
    // Sorting by last run time can move the active tile while a game is open.
    if (id && selected !== id) select(id)
  }, [id, selected])

  function move(delta: number): void {
    if (list.length) select(list[(index + delta + list.length) % list.length])
    panel.current?.focus({ preventScroll: true })
  }
  async function launch(): Promise<void> {
    if (!id || launching.current || useRunningGames.getState().runningGames.includes(id)) return
    launching.current = true
    setPending(true)
    panel.current?.focus({ preventScroll: true })
    try {
      const path = meta[id].gamePath!
      const [valid] = await ipcManager.invoke('system:check-if-path-exist', [path])
      if (!valid) {
        useGamePathStore.getState().setValidity(path, false)
        toast.error(t('utils:game.starting.pathInvalid'))
        return
      }
      if (panel.current) await startGame(id)
    } catch {
      toast.error(t('utils:notifications.gameLaunchFailed'))
    } finally {
      launching.current = false
      setPending(false)
    }
  }

  function onArtLoad(e: React.SyntheticEvent<HTMLImageElement>): void {
    // Store capsules and social preview cards normally carry the title already.
    // Keep the localized name, without a second oversized logo.
    const { naturalWidth: w, naturalHeight: h } = e.currentTarget
    const branded =
      (w === 1232 && h === 706) ||
      (w === 920 && h === 430) ||
      (w === 1200 && h === 630) ||
      (w === 1280 && h === 675)
    setBrandedId(branded ? id : '')
    const theme = sampleArtwork(e.currentTarget, corner)
    if (!theme) return
    e.currentTarget.style.setProperty('--bp-position', theme.position)
    setCorner((current) => current ?? theme.corner)
    setAccent(theme.accent)
  }
  function toggleArt(): void {
    setPoster(!poster)
    localStorage.setItem('bigPicture.fullBleedView', poster ? 'background' : 'poster')
    panel.current?.focus({ preventScroll: true })
  }
  function changeShelf(): void {
    setRecent(!recent)
    setControl(-1)
    panel.current?.focus({ preventScroll: true })
  }
  function activate(n: number): void {
    if (pending) return
    if (n === 1) changeShelf()
    else if (n === 2) {
      if (poster) setCorner(corner?.endsWith('right') ? 'left' : 'right')
      else setCorner(corners[(corners.indexOf(corner ?? 'left') + 1) % corners.length])
    } else if (n === 3) toggleArt()
    else if (n === 4) close()
    else void launch()
  }
  useLayoutEffect(() => {
    handler.current = (action) => {
      if (launching.current) return
      if (action === 'artwork' && id) {
        toggleArt()
        return
      }
      if (clean && (action === 'left' || action === 'right')) {
        move(action === 'left' ? -1 : 1)
        return
      }
      if (clean || action === 'back') {
        setClean(!clean)
        panel.current?.focus({ preventScroll: true })
        return
      }
      if (action === 'previous' || action === 'next') {
        changeShelf()
        return
      }
      if (action === 'confirm') {
        activate(control)
        return
      }
      panel.current?.focus({ preventScroll: true })
      if (action === 'down' || action === 'up') {
        setControl(action === 'up' ? -1 : control === -1 ? (id ? 0 : 1) : control)
      } else {
        const delta = action === 'left' ? -1 : 1
        if (control === -1 && id) move(delta)
        else setControl(Math.max(id ? 0 : 1, Math.min(controls.length - 1, control + delta)))
      }
    }
    return () => {
      handler.current = null
    }
  })

  const controls = [
    {
      icon: pending || running ? 'icon-[mdi--progress-clock]' : 'icon-[mdi--play]',
      label: pending
        ? t('bigPicture.launching')
        : running
          ? t('bigPicture.running')
          : t('bigPicture.play')
    },
    {
      icon: recent ? 'icon-[mdi--view-grid-outline]' : 'icon-[mdi--history]',
      label: recent ? t('bigPicture.library') : t('bigPicture.recent')
    },
    { icon: 'icon-[mdi--view-dashboard-outline]', label: t('bigPicture.layout') },
    {
      icon: poster ? 'icon-[mdi--panorama-outline]' : 'icon-[mdi--image-outline]',
      label: poster ? t('bigPicture.background') : t('bigPicture.poster')
    },
    { icon: 'icon-[mdi--fullscreen-exit]', label: t('bigPicture.close') }
  ]
  const art = id && !hideArt(id)
  return (
    <div
      ref={panel}
      role="dialog"
      aria-modal="true"
      aria-label={t('bigPicture.open')}
      className="bp"
      tabIndex={-1}
      data-poster={poster}
      data-corner={poster ? (corner?.endsWith('right') ? 'right' : 'left') : (corner ?? 'left')}
      data-clean={clean}
      style={{ '--bp-art': art ? accent : 'var(--secondary)' } as React.CSSProperties}
      onClick={(event) => {
        if (clean || event.target === event.currentTarget) setClean(!clean)
      }}
      onContextMenu={(event) => {
        event.preventDefault()
        setClean(!clean)
      }}
    >
      {art && (
        <div key={id + poster} className="bp-art">
          <GameArtwork id={id} poster={poster} onLoad={onArtLoad} />
        </div>
      )}
      <div className="bp-chrome" inert={clean}>
        <Clock />
        <section className="bp-dock">
          {id ? (
            <>
              <div aria-live="polite" className="bp-heading">
                <GameInfo
                  key={id}
                  id={id}
                  title={title(id)}
                  hidden={hiddenTitle(id)}
                  showArt={!!art && !poster && brandedId !== id}
                />
              </div>
              <div className="bp-counter">
                <span
                  className={recent ? 'icon-[mdi--history]' : 'icon-[mdi--view-grid-outline]'}
                  aria-label={recent ? t('bigPicture.recent') : t('bigPicture.library')}
                  role="img"
                />
                {String(index + 1).padStart(2, '0')} <i>/</i> {String(list.length).padStart(2, '0')}
              </div>
              <div className="bp-shelf" data-active={control === -1}>
                <button
                  className="bp-arrow"
                  disabled={pending || list.length < 2}
                  aria-label={t('bigPicture.previous')}
                  onClick={() => {
                    setControl(-1)
                    move(-1)
                  }}
                >
                  <span className="icon-[mdi--chevron-left]" />
                </button>
                {list.slice(start, start + PAGE).map((key, offset) => (
                  <button
                    key={key}
                    className="bp-tile"
                    data-selected={key === id}
                    aria-pressed={key === id}
                    aria-label={title(key)}
                    disabled={pending}
                    onClick={() => {
                      setControl(-1)
                      if (key === id) void launch()
                      else move(start + offset - index)
                    }}
                  >
                    <span className="bp-fallback">{title(key)}</span>
                    {!hideArt(key) && <GameArtwork key={String(poster)} id={key} poster={poster} />}
                  </button>
                ))}
                <button
                  className="bp-arrow"
                  disabled={pending || list.length < 2}
                  aria-label={t('bigPicture.next')}
                  onClick={() => {
                    setControl(-1)
                    move(1)
                  }}
                >
                  <span className="icon-[mdi--chevron-right]" />
                </button>
              </div>
            </>
          ) : (
            <div className="bp-empty">
              {!loaded
                ? t('showcase.loadingGames')
                : recent
                  ? t('bigPicture.noRecent')
                  : t('bigPicture.empty')}
            </div>
          )}
          <div className="bp-commands">
            {controls.map(({ icon, label }, n) => (
              <button
                key={n}
                className={n === 0 ? 'bp-launch' : ''}
                aria-label={label}
                title={n === 3 ? label + ' (X)' : label}
                aria-keyshortcuts={n === 3 ? 'X' : undefined}
                data-active={control === n}
                disabled={pending || ((!id || running) && n === 0)}
                onClick={() => activate(n)}
              >
                <span className={icon} />
                {(n < 2 || control === n) && <strong>{label}</strong>}
              </button>
            ))}
            <span
              className={
                connected ? 'icon-[mdi--gamepad-variant-outline]' : 'icon-[mdi--keyboard-outline]'
              }
              aria-label={connected ? t('bigPicture.connected') : t('bigPicture.keyboard')}
              role="img"
            />
          </div>
        </section>
      </div>
    </div>
  )
}

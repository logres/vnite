import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { ipcManager } from '~/app/ipc'
import { useGameRegistry } from '~/stores/game'
import { useBackupStore } from '~/stores/utils'
import { frameAnchor, requestPhase, type PicturePhase } from './transition'

// A hidden or minimized Electron window can suspend animation frames. Never
// leave the desktop inert indefinitely while waiting for the compositor.
function afterPaint(frames: number, budget: number): Promise<void> {
  return new Promise((resolve) => {
    let frame = 0
    const timer = window.setTimeout(done, budget)
    function done(): void {
      window.clearTimeout(timer)
      cancelAnimationFrame(frame)
      resolve()
    }
    function next(): void {
      if (--frames === 0) done()
      else frame = requestAnimationFrame(next)
    }
    frame = requestAnimationFrame(next)
  })
}

function frameScene(node: HTMLElement): void {
  const display = window.screen as Screen & { availLeft?: number; availTop?: number }
  const x = frameAnchor(display.width, innerWidth, window.screenX - (display.availLeft ?? 0))
  const y = frameAnchor(display.height, innerHeight, window.screenY - (display.availTop ?? 0))
  node.style.setProperty('--bp-screen-w', display.width + 'px')
  node.style.setProperty('--bp-screen-h', display.height + 'px')
  node.style.setProperty('--bp-x', String(x))
  node.style.setProperty('--bp-y', String(y))
}

// Wait only for the current fade, including a partial reversal. Leave a bounded
// fallback for hidden windows where Chromium may stop advancing the timeline.
async function finishOpacity(node: Element): Promise<void> {
  const fade = node
    .getAnimations()
    .find(
      (animation) =>
        animation instanceof CSSTransition && animation.transitionProperty === 'opacity'
    )
  if (!fade || document.hidden) return
  const duration = Number(fade.effect?.getComputedTiming().endTime) || 0
  let timer = 0
  await Promise.race([
    fade.finished.catch(() => {}),
    new Promise<void>((resolve) => {
      timer = window.setTimeout(resolve, Math.min(duration + 100, 1500))
    })
  ])
  window.clearTimeout(timer)
}

export function usePictureTransition(): {
  panel: React.RefObject<HTMLDivElement | null>
  phase: PicturePhase
  mounted: boolean
  streamEntry: boolean
  close: () => void
  toggle: () => void
} {
  const { t } = useTranslation('game')
  const [phase, setPhase] = useState<PicturePhase>('desktop')
  const panel = useRef<HTMLDivElement>(null)
  const wanted = useRef(false)
  const resizing = useRef(false)
  const openedForStream = useRef<boolean | undefined>(undefined)
  const [endingStream, setEndingStream] = useState(false)
  const [streamEntry, setStreamEntry] = useState(false)
  const loaded = useGameRegistry((s) => s.gamesLoaded)
  const mounted = phase !== 'desktop'

  function request(enable: boolean, stream = false): void {
    if (enable && useBackupStore.getState().isBackingUp) return
    if (enable && !wanted.current) setStreamEntry(stream)
    wanted.current = enable
    if (!resizing.current) setPhase((current) => requestPhase(current, enable))
  }

  useEffect(() => {
    if (!loaded) return
    let cancelWait: (() => void) | undefined
    const stop = ipcManager.on('window:stream-big-picture', (_, active) => {
      cancelWait?.()
      cancelWait = undefined
      if (active) {
        // Leave an existing local Big Picture session alone on disconnect.
        setEndingStream(false)
        openedForStream.current ??= !wanted.current
        if (useBackupStore.getState().isBackingUp) {
          cancelWait = useBackupStore.subscribe(({ isBackingUp }) => {
            if (isBackingUp) return
            cancelWait?.()
            cancelWait = undefined
            request(true, true)
          })
        } else {
          request(true, true)
        }
      } else {
        if (openedForStream.current) {
          setEndingStream(true)
          request(false)
        } else {
          ipcManager.send('window:stream-finished')
        }
        openedForStream.current = undefined
      }
    })
    ipcManager.send('window:stream-ready')
    return () => {
      cancelWait?.()
      stop()
    }
  }, [loaded])

  useLayoutEffect(() => {
    if (!endingStream || phase !== 'desktop') return
    ipcManager.send('window:stream-finished')
    setEndingStream(false)
  }, [endingStream, phase])

  useEffect(
    () =>
      ipcManager.on('window:big-picture-exited', () => {
        wanted.current = false
        setPhase((previous) => (previous === 'desktop' ? previous : 'revealing'))
      }),
    []
  )

  useLayoutEffect(() => {
    const surface = panel.current
    if (!surface || phase === 'open' || phase === 'desktop') return
    let cancelled = false
    if (phase === 'covering') frameScene(surface)
    async function change(node: HTMLElement): Promise<void> {
      const entering = phase === 'covering'
      const motion = phase === 'hiding' ? node.querySelector('.bp-veil') : node
      if (motion) await finishOpacity(motion)
      if (cancelled) return
      if (phase === 'revealing') {
        setPhase(wanted.current ? 'covering' : 'desktop')
        return
      }
      await afterPaint(1, 48)
      if (cancelled) return
      resizing.current = true
      try {
        await ipcManager.invoke('window:big-picture', entering)
        // The IPC reply can precede Chromium's resize and layout passes.
        await afterPaint(2, 80)
      } catch {
        if (cancelled) return
        wanted.current = !entering
        setPhase(entering ? 'revealing' : 'open')
        toast.error(t('bigPicture.windowError'))
        return
      } finally {
        resizing.current = false
      }
      if (cancelled) return
      if (entering) setPhase(wanted.current ? 'open' : 'hiding')
      else setPhase(wanted.current ? 'covering' : 'revealing')
    }
    void change(surface)
    return () => {
      cancelled = true
    }
  }, [phase, t])

  return {
    panel,
    phase,
    mounted,
    streamEntry,
    close: () => request(false),
    toggle: () => request(!wanted.current)
  }
}

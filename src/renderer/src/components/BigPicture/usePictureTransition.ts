import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { ipcManager } from '~/app/ipc'
import { useBackupStore } from '~/stores/utils'
import { requestPhase, type PicturePhase } from './transition'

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

// The opaque layer is the only barrier to resizing. Artwork, logo and controls
// can keep moving independently. Reduced motion has no transition to wait for.
async function finishOpacity(node: Element): Promise<void> {
  const fade = node
    .getAnimations()
    .find(
      (animation) =>
        animation instanceof CSSTransition && animation.transitionProperty === 'opacity'
    )
  if (!fade) return
  let timer = 0
  await Promise.race([
    fade.finished.catch(() => {}),
    new Promise<void>((resolve) => {
      timer = window.setTimeout(resolve, 350)
    })
  ])
  window.clearTimeout(timer)
}

export function usePictureTransition(): {
  panel: React.RefObject<HTMLDivElement | null>
  phase: PicturePhase
  mounted: boolean
  close: () => void
  toggle: () => void
} {
  const { t } = useTranslation('game')
  const [phase, setPhase] = useState<PicturePhase>('desktop')
  const panel = useRef<HTMLDivElement>(null)
  const wanted = useRef(false)
  const resizing = useRef(false)
  const mounted = phase !== 'desktop'

  function request(enable: boolean): void {
    if (enable && useBackupStore.getState().isBackingUp) return
    wanted.current = enable
    if (!resizing.current) setPhase((current) => requestPhase(current, enable))
  }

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
    // Fade over the desktop on entry and over the artwork on exit.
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
    close: () => request(false),
    toggle: () => request(!wanted.current)
  }
}

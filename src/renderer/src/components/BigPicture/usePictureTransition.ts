import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { ipcManager } from '~/app/ipc'
import { useBackupStore } from '~/stores/utils'

export type PicturePhase = 'desktop' | 'covering' | 'open' | 'hiding' | 'revealing'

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

async function finishMotion(node: Element): Promise<void> {
  const animations = node.getAnimations().filter((a) => a instanceof CSSAnimation)
  if (!animations.length) return
  let timer = 0
  await Promise.race([
    Promise.allSettled(animations.map((a) => a.finished)),
    new Promise<void>((resolve) => {
      timer = window.setTimeout(resolve, 250)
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
  const mounted = phase !== 'desktop'

  function request(enable: boolean): void {
    if (enable && useBackupStore.getState().isBackingUp) return
    wanted.current = enable
    if (phase === 'desktop' && enable) setPhase('covering')
    if (phase === 'open' && !enable) setPhase('hiding')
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
    // Let the artwork cover the old layout before changing the native window.
    // Hide controls during both resizes so they never jump between two layouts.
    async function change(node: HTMLElement): Promise<void> {
      const entering = phase === 'covering'
      const motion = phase === 'hiding' ? node.querySelector('.bp-chrome') : node
      if (motion) await finishMotion(motion)
      if (cancelled) return
      if (phase === 'revealing') {
        setPhase(wanted.current ? 'covering' : 'desktop')
        return
      }
      if (wanted.current !== entering) {
        setPhase(entering ? 'revealing' : 'open')
        return
      }
      await afterPaint(1, 48)
      if (cancelled) return
      try {
        await ipcManager.invoke('window:big-picture', entering)
      } catch {
        if (cancelled) return
        wanted.current = !entering
        setPhase(entering ? 'revealing' : 'open')
        toast.error(t('bigPicture.windowError'))
        return
      }
      // The IPC reply can precede Chromium's resize and layout passes.
      await afterPaint(2, 80)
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

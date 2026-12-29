import type { BigPictureAction } from './input'

export type PicturePhase = 'desktop' | 'covering' | 'open' | 'hiding' | 'revealing'

type IdleHost = Pick<
  Window,
  'setTimeout' | 'clearTimeout' | 'requestIdleCallback' | 'cancelIdleCallback'
>

// Wait for browsing to settle, then yield to any work the renderer already has.
// There is deliberately no deadline that could force a preview over active input.
export function schedulePreview(host: IdleHost, prepare: () => void): () => void {
  let job: number | undefined
  const timer = host.setTimeout(() => {
    job = host.requestIdleCallback(prepare)
  }, 750)
  return () => {
    host.clearTimeout(timer)
    if (job !== undefined) host.cancelIdleCallback(job)
  }
}

// Place the fullscreen illustration behind a smaller desktop window. Express
// the offset as a fraction of the overscan so CSS takes it to zero on resize
// in the same layout pass, even on displays to the left of the primary one.
export function frameAnchor(display: number, viewport: number, offset: number): number {
  if (display <= viewport) return 0.5
  return Math.max(0, Math.min(1, offset / (display - viewport)))
}

// CSS can reverse an unfinished fade immediately. Once native work starts, the
// caller records the latest intent and waits for the new bounds before reversing.
export function requestPhase(phase: PicturePhase, enable: boolean): PicturePhase {
  if (enable) {
    if (phase === 'hiding') return 'open'
    return phase === 'open' ? phase : 'covering'
  }
  if (phase === 'open') return 'hiding'
  return phase === 'covering' ? 'revealing' : phase
}

// Early navigation is useful even before fullscreen settles. A blind confirm
// must not launch a game. Back and menu are handled by the window controller.
export function acceptsAction(phase: PicturePhase, action: BigPictureAction): boolean {
  if (phase === 'open') return true
  if (phase !== 'covering') return false
  return [
    'left',
    'right',
    'up',
    'down',
    'previous',
    'next',
    'library',
    'previousGroup',
    'nextGroup'
  ].includes(action)
}

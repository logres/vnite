import type { BigPictureAction } from './input'

export type PicturePhase = 'desktop' | 'covering' | 'open' | 'hiding' | 'revealing'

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
  return ['left', 'right', 'up', 'down', 'previous', 'next', 'library'].includes(action)
}

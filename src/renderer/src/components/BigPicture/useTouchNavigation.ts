import { useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { doubleTap, TouchStroke, type CoverTap, type Swipe } from './touch'

type Actions = {
  engage: () => void
  swipe: (direction: Swipe) => void
  pick: (game: string) => void
  launch?: (game: string) => void
  background: () => void
}

export function useTouchNavigation(
  panel: RefObject<HTMLDivElement | null>,
  enabled: boolean,
  actions: Actions
): boolean {
  const [touch, setTouch] = useState(false)
  const latest = useRef(actions)
  useLayoutEffect(() => {
    latest.current = actions
  })

  useLayoutEffect(() => {
    if (!panel.current || !enabled) return
    const root = panel.current
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)')
    let lastTap: CoverTap | undefined
    let active:
      | {
          stroke: TouchStroke
          target: Element
          row: HTMLElement | null
          previous?: CoverTap
          started: number
        }
      | undefined

    function cancel(): void {
      lastTap = undefined
      if (active?.row) {
        active.row.removeAttribute('data-dragging')
        active.row.style.removeProperty('translate')
      }
      active = undefined
    }

    function start(event: TouchEvent): void {
      // Chromium otherwise promotes a release to mouse down/up + click on
      // whichever tile has slid into the old position. Route taps explicitly.
      event.preventDefault()
      // Any intervening gesture consumes the first tap, including a second
      // finger, a drag, or a cancelled touch that never produces a release.
      const previous = lastTap
      cancel()
      setTouch(true)
      latest.current.engage()
      if (event.touches.length !== 1 || !(event.target instanceof Element)) return
      active = {
        previous,
        started: event.timeStamp,
        stroke: new TouchStroke(
          event.touches[0],
          event.timeStamp,
          Math.min(innerWidth, innerHeight)
        ),
        target: event.target,
        row: root.querySelector('.bp-shelf, .bp-wall')
      }
    }

    function move(event: TouchEvent): void {
      if (!active || event.touches.length !== 1) return cancel()
      const { row, stroke } = active
      const { x, y } = stroke.track(event.touches[0])
      if (row && !reduced.matches && (x || y || row.hasAttribute('data-dragging'))) {
        row.dataset.dragging = ''
        row.style.translate = x + 'px ' + y + 'px'
      }
    }

    function end(event: TouchEvent): void {
      const gesture = active
      cancel()
      if (!gesture || event.touches.length || event.changedTouches.length !== 1) return
      const contact = event.changedTouches[0]
      const result = gesture.stroke.finish(contact, event.timeStamp)
      if (!result) return
      if (result !== 'tap') return latest.current.swipe(result)

      const { target } = gesture
      if (!root.contains(target)) return
      const button = target.closest('button')
      if (!button) {
        if (target === root) latest.current.background()
        return
      }
      if (button.disabled) return
      const key = button.dataset.game
      if (!key) return button.click()
      const { launch, pick } = latest.current
      if (launch && event.timeStamp - gesture.started < 260) {
        const tap = { game: key, x: contact.clientX, y: contact.clientY, time: event.timeStamp }
        if (doubleTap(gesture.previous, tap, Math.min(innerWidth, innerHeight))) return launch(key)
        lastTap = tap
      }
      pick(key)
    }

    function mouse(event: PointerEvent): void {
      if (event.pointerType !== 'mouse' || active) return
      if (event.type === 'pointerdown') lastTap = undefined
      if (event.type === 'pointerdown' || event.movementX || event.movementY) setTouch(false)
    }

    root.addEventListener('touchstart', start, { passive: false })
    root.addEventListener('touchmove', move)
    root.addEventListener('touchend', end)
    root.addEventListener('touchcancel', cancel)
    root.addEventListener('pointermove', mouse)
    root.addEventListener('pointerdown', mouse)
    window.addEventListener('blur', cancel)
    window.addEventListener('keydown', cancel)
    window.addEventListener('resize', cancel)
    document.addEventListener('visibilitychange', cancel)
    return () => {
      cancel()
      root.removeEventListener('touchstart', start)
      root.removeEventListener('touchmove', move)
      root.removeEventListener('touchend', end)
      root.removeEventListener('touchcancel', cancel)
      root.removeEventListener('pointermove', mouse)
      root.removeEventListener('pointerdown', mouse)
      window.removeEventListener('blur', cancel)
      window.removeEventListener('keydown', cancel)
      window.removeEventListener('resize', cancel)
      document.removeEventListener('visibilitychange', cancel)
    }
  }, [enabled, panel])
  return touch
}

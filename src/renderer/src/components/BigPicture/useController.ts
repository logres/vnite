import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createGamepadReader, type BigPictureAction } from './input'

const keys: Record<string, BigPictureAction> = {
  ArrowLeft: 'left',
  ArrowRight: 'right',
  ArrowUp: 'up',
  ArrowDown: 'down',
  Enter: 'confirm',
  ' ': 'confirm',
  Escape: 'escape',
  q: 'previous',
  Q: 'previous',
  e: 'next',
  E: 'next',
  y: 'library',
  Y: 'library',
  p: 'gallery',
  P: 'gallery',
  m: 'music',
  M: 'music',
  s: 'effects',
  S: 'effects',
  x: 'artwork',
  X: 'artwork',
  PageUp: 'previous',
  PageDown: 'next',
  '[': 'previousGroup',
  ']': 'nextGroup',
  F11: 'menu'
}

function otherModal(): boolean {
  return !!document.querySelector(
    'dialog[open], [role="alertdialog"], [role="dialog"]:not(.bp), .modal.active'
  )
}

// Keep the same edge detector across re-renders, including the frame that opens the overlay.
export function useController(
  open: boolean,
  dispatch: (action: BigPictureAction) => boolean
): boolean {
  const [connected, setConnected] = useState(false)
  const current = useRef({ open, dispatch })
  useLayoutEffect(() => {
    current.current = { open, dispatch }
  })

  useEffect(() => {
    const reader = createGamepadReader()
    let frame = 0
    let neutralRequired = false
    let hasPad = false
    let openingKey = false

    function keydown(event: KeyboardEvent): void {
      const action = keys[event.key]
      if (
        !action ||
        (!current.current.open && action !== 'menu') ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        otherModal()
      )
        return
      if (
        action === 'confirm' &&
        event.target instanceof Element &&
        event.target.closest('.bp button')
      ) {
        if (event.repeat) event.preventDefault()
        return
      }
      event.preventDefault()
      event.stopImmediatePropagation()
      if (event.repeat && (!event.key.startsWith('Arrow') || (openingKey && action === 'up')))
        return
      if (action === 'up' && !event.repeat) openingKey = false
      if (current.current.dispatch(action) && action === 'up') openingKey = true
    }

    function poll(now: number): void {
      frame = 0
      if (!document.hasFocus() || document.hidden) return
      const pads = navigator.getGamepads?.() ?? []
      const live = pads.some((pad) => pad?.mapping === 'standard')
      if (live !== hasPad) {
        hasPad = live
        setConnected(live)
      }
      // Park on disconnect. Chromium wakes us when the next pad becomes available.
      const action = reader.poll(pads, now)
      if (!live) return
      frame = requestAnimationFrame(poll)
      if (neutralRequired) {
        reader.reset()
        neutralRequired = false
        return
      }
      if (action && (current.current.open || action === 'menu') && !otherModal()) {
        if (current.current.dispatch(action)) reader.reset()
      }
    }
    function wake(): void {
      if (!frame) frame = requestAnimationFrame(poll)
    }
    function suspend(): void {
      cancelAnimationFrame(frame)
      frame = 0
      neutralRequired = true
    }
    function visibility(): void {
      if (document.hidden) suspend()
      else wake()
    }
    window.addEventListener('keydown', keydown, true)
    window.addEventListener('gamepadconnected', wake)
    window.addEventListener('focus', wake)
    window.addEventListener('blur', suspend)
    document.addEventListener('visibilitychange', visibility)
    wake()
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('keydown', keydown, true)
      window.removeEventListener('gamepadconnected', wake)
      window.removeEventListener('focus', wake)
      window.removeEventListener('blur', suspend)
      document.removeEventListener('visibilitychange', visibility)
    }
  }, [])
  return connected
}

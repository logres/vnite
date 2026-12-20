import { useLayoutEffect, useRef, type RefObject } from 'react'

// Animate surviving cards from their old visual positions. The flex layout
// is committed once, and only transforms change between frames.
export function useShelfMotion(selected: string, paused: boolean): RefObject<HTMLElement | null> {
  const shelf = useRef<HTMLElement>(null)
  const previous = useRef(new Map<HTMLElement, { left: number; width: number }>())
  useLayoutEffect(() => {
    const saved = previous.current
    const next = new Map<HTMLElement, { left: number; width: number }>()
    previous.current = next
    const root = shelf.current
    // Never compare pre-fullscreen card geometry with the resized shelf.
    if (!root || paused || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const cards = Array.from(root.querySelectorAll<HTMLElement>('.bp-tile'))
    const changes = cards.map((card) => {
      const box = { left: card.offsetLeft, width: card.offsetWidth }
      next.set(card, box)
      const from = saved.get(card)
      if (!from || !box.width || Math.abs(from.left - box.left) > box.width * 2.8) return
      const dx = from.left - box.left
      const scale = from.width / box.width
      return { card, dx, scale }
    })
    for (const change of changes) {
      if (!change) continue
      const { card, dx, scale } = change
      if (!dx && scale === 1) continue
      card.animate(
        [{ transform: 'translateX(' + dx + 'px) scale(' + scale + ')' }, { transform: 'none' }],
        { duration: 150, easing: 'cubic-bezier(.2,.65,.3,1)' }
      )
    }
  }, [selected, paused])
  return shelf
}

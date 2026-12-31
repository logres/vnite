import { useEffect, useLayoutEffect, useMemo, useState } from 'react'
import type { GameMetaInfo } from '~/stores/game'
import { galleryOrder, scheduleSlide } from './gallery'
import { artworkDigest } from './useArtworkFrames'

type Slide = { id: string; paused: boolean; automatic: boolean }

export function useGallery(
  enabled: boolean,
  visible: boolean,
  ids: string[],
  meta: Record<string, GameMetaInfo>
): {
  order: readonly string[]
  slide?: Slide
  neighbor?: string
  start: (id: string) => void
  close: () => void
  step: (delta: number) => void
  togglePause: () => void
} {
  const [current, setCurrent] = useState<Slide>()
  const order = useMemo(
    () => (enabled ? galleryOrder(ids, meta, (key) => !!artworkDigest(key, 'background')) : []),
    [enabled, ids, meta]
  )
  // Keep browsing separate from the real shelf cursor. Back can return to
  // its exact place; only an explicit pick may change the game on the shelf.
  const index = current ? order.indexOf(current.id) : -1
  const slide = index >= 0 ? current : undefined
  const neighbor = slide && order.length > 1 ? order[(index + 1) % order.length] : undefined
  useLayoutEffect(() => {
    if (current && !slide) setCurrent(undefined)
  }, [current, slide])

  useEffect(() => {
    if (!visible || !slide || !neighbor || slide.paused) return
    return scheduleSlide(window, document, () => {
      setCurrent((prev) =>
        prev === slide ? { id: neighbor, paused: false, automatic: true } : prev
      )
    })
  }, [visible, slide, neighbor])

  return {
    order,
    slide,
    neighbor,
    start: (id) => {
      if (order.length)
        setCurrent({ id: order.includes(id) ? id : order[0], paused: false, automatic: false })
    },
    close: () => setCurrent(undefined),
    step: (delta) => {
      if (!neighbor) return
      setCurrent((prev) => {
        if (!prev) return prev
        const next = (order.indexOf(prev.id) + delta + order.length) % order.length
        return { ...prev, id: order[next], automatic: false }
      })
    },
    togglePause: () => {
      if (neighbor) setCurrent((prev) => prev && { ...prev, paused: !prev.paused })
    }
  }
}

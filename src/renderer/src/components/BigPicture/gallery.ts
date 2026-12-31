type Visibility = { nsfw?: boolean; hideFromRecentGames?: boolean }

// Unlike normal browsing, a slideshow brings titles to the screen without
// an individual click. Never include hidden or marked works, even if unblurred.
export function galleryOrder(
  ids: readonly string[],
  meta: Record<string, Visibility>,
  hasArt: (id: string) => boolean
): string[] {
  return ids.filter((id) => {
    const game = meta[id]
    return game && !game.nsfw && !game.hideFromRecentGames && hasArt(id)
  })
}

export const slideInterval = 24_000

// One timer per photograph. An inactive window does no rotation and never
// "catches up" by flipping several covers when the user returns.
export function scheduleSlide(
  host: EventTarget,
  page: Pick<Document, 'hidden' | 'hasFocus'> & EventTarget,
  advance: () => void
): () => void {
  let timer: ReturnType<typeof setTimeout>
  function pause(): void {
    clearTimeout(timer)
  }
  function resume(): void {
    pause()
    if (page.hidden || !page.hasFocus()) return
    timer = setTimeout(() => {
      stop()
      if (!page.hidden && page.hasFocus()) advance()
    }, slideInterval)
  }
  function stop(): void {
    pause()
    host.removeEventListener('focus', resume)
    host.removeEventListener('blur', pause)
    page.removeEventListener('visibilitychange', resume)
  }
  host.addEventListener('focus', resume)
  host.addEventListener('blur', pause)
  page.addEventListener('visibilitychange', resume)
  resume()
  return stop
}

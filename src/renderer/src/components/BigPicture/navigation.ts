export const columns = 5
export const pageSize = columns * 5

// Resolve just once, on entry. Process notifications must not move a user's
// selection while they are browsing the shelf.
export function entryGame(
  desktopGame: string,
  stream: boolean,
  running: readonly string[],
  canResume: (id: string) => boolean
): string {
  if (!stream || (running.includes(desktopGame) && canResume(desktopGame))) return desktopGame
  return [...running].reverse().find(canResume) ?? desktopGame
}

// Pointer selection changes the hero immediately, but keeps the clicked cover
// under the pointer. Directional navigation resumes from the chosen title.
export function shelfCovers(ids: string[], selected: number, anchor?: string): string[] {
  const first = anchor ? ids.indexOf(anchor) : -1
  const pinned = first >= 0 && (selected - first + ids.length) % ids.length < columns
  const start = pinned ? first : selected
  return ids.slice(0, columns).map((_, i) => ids[(start + i) % ids.length])
}

type Collection = { _id: string; name: string; sort: number; games: string[] }
type History = { playTime: number; lastRunDate?: string; hideFromRecentGames?: boolean }
export type Shelf = { key: string; name: string; ids: string[] }

export function buildShelves(
  games: string[],
  collections: Collection[],
  history: (id: string) => History | undefined,
  labels: { all: string; recent: string; frequent: string }
): Shelf[] {
  const available = new Set(games)
  const shelves: Shelf[] = [{ key: 'all', name: labels.all, ids: games }]
  const played = games.flatMap((id) => {
    const record = history(id)
    if (!record || record.hideFromRecentGames) return []
    return [{ id, recent: Date.parse(record.lastRunDate ?? ''), frequent: record.playTime }]
  })
  for (const key of ['recent', 'frequent'] as const) {
    const ids = played
      .filter((row) => row[key] > 0)
      .sort((a, b) => b[key] - a[key])
      .slice(0, columns)
      .map((row) => row.id)
    if (ids.length) shelves.push({ key, name: labels[key], ids })
  }
  for (const c of [...collections].sort((a, b) => a.sort - b.sort)) {
    const ids = [...new Set(c.games.filter((id) => available.has(id)))]
    if (ids.length) shelves.push({ key: 'collection/' + c._id, name: c.name, ids })
  }
  return shelves
}

type Position = { key: string; remembered: Record<string, string> }
export type Focus = {
  id: string
  row?: Position
  library?: Position & { home: string }
}
export type Move =
  | 'left'
  | 'right'
  | 'up'
  | 'down'
  | 'previous'
  | 'next'
  | 'library'
  | 'confirm'
  | 'back'

function wrap(i: number, length: number): number {
  return ((i % length) + length) % length
}

export function resolveFocus(
  focus: Focus,
  shelves: Shelf[]
): { shelf: Shelf; index: number; id: string } {
  const key = focus.library?.key ?? focus.row?.key
  const shelf = shelves.find((s) => s.key === key) ?? shelves[0]
  const index = Math.max(0, shelf.ids.indexOf(focus.id))
  return { shelf, index, id: shelf.ids[index] ?? '' }
}

// Vertical wrap stays in the same column, including when the last row is short.
export function navigate(focus: Focus, shelves: Shelf[], action: Move): Focus {
  const { shelf, index, id } = resolveFocus(focus, shelves)
  const ids = shelf.ids
  const lib = focus.library
  if (!lib) {
    if (!id) return focus
    if (action === 'up' || action === 'library')
      return {
        ...focus,
        id,
        library: { home: id, key: shelf.key, remembered: focus.row?.remembered ?? {} }
      }
    if (ids.length === 1) return focus
    const jump = ids.length > columns ? columns : 1
    if (action === 'previous' || action === 'next')
      return { ...focus, id: ids[wrap(index + (action === 'next' ? jump : -jump), ids.length)] }
    if (action === 'left' || action === 'right')
      return { ...focus, id: ids[wrap(index + (action === 'right' ? 1 : -1), ids.length)] }
    return focus
  }
  if (action === 'back') {
    const home = focus.row ? { id: lib.home, row: focus.row } : { id: lib.home }
    return { ...home, id: resolveFocus(home, shelves).id }
  }
  if (action === 'confirm') return pickCover(focus, id)
  if (action === 'next' || action === 'previous') {
    const next =
      shelves[wrap(shelves.indexOf(shelf) + (action === 'next' ? 1 : -1), shelves.length)]
    const remembered = { ...lib.remembered, [shelf.key]: id }
    // The first visit to Recent is a shortcut back to the last game played.
    const target = remembered[next.key] ?? (next.key === 'recent' ? next.ids[0] : id)
    return {
      ...focus,
      id: next.ids.includes(target) ? target : next.ids.includes(id) ? id : (next.ids[0] ?? ''),
      library: { ...lib, key: next.key, remembered }
    }
  }
  if (!id) return focus
  const col = index % columns
  const row = Math.floor(index / columns)
  let dest = index
  if (action === 'left' || action === 'right') {
    const first = row * columns
    dest = first + wrap(col + (action === 'right' ? 1 : -1), Math.min(columns, ids.length - first))
  }
  if (action === 'up' || action === 'down') {
    const height = Math.ceil((ids.length - col) / columns)
    dest = col + columns * wrap(row + (action === 'down' ? 1 : -1), height)
  }
  return dest === index ? focus : { ...focus, id: ids[dest] }
}

// The shelf can browse a collection directly. A grid visit keeps the
// original shelf until a tile is chosen, so Back can always undo the visit.
export function pickCover(focus: Focus, id: string): Focus {
  const position = focus.library ?? focus.row
  if (!position) return { id }
  return { id, row: { key: position.key, remembered: position.remembered } }
}

export function switchShelf(focus: Focus, shelves: Shelf[], direction: 'previous' | 'next'): Focus {
  if (shelves.length < 2) return focus
  if (focus.library) return navigate(focus, shelves, direction)
  const grid = navigate(focus, shelves, 'library')
  const next = navigate(grid, shelves, direction)
  return pickCover(next, next.id)
}

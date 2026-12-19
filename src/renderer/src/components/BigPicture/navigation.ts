export const columns = 5
export const pageSize = columns * 5
type Collection = { _id: string; name: string; sort: number; games: string[] }
export type Shelf = { key: string; name: string; ids: string[] }

export function buildShelves(
  games: string[],
  collections: Collection[],
  playTime: (id: string) => number,
  labels: { all: string; frequent: string }
): Shelf[] {
  const available = new Set(games)
  const shelves: Shelf[] = [{ key: 'all', name: labels.all, ids: games }]
  const frequent = games
    .map((id) => ({ id, time: playTime(id) }))
    .filter((row) => row.time > 0)
    .sort((a, b) => b.time - a.time)
    .slice(0, columns)
    .map((row) => row.id)
  if (frequent.length) shelves.push({ key: 'frequent', name: labels.frequent, ids: frequent })
  for (const c of [...collections].sort((a, b) => a.sort - b.sort)) {
    const ids = [...new Set(c.games.filter((id) => available.has(id)))]
    if (ids.length) shelves.push({ key: 'collection/' + c._id, name: c.name, ids })
  }
  return shelves
}

export type Focus = {
  id: string
  library?: { home: string; key: string; remembered: Record<string, string> }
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
  const shelf = shelves.find((s) => s.key === focus.library?.key) ?? shelves[0]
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
      return { id, library: { home: id, key: shelf.key, remembered: {} } }
    const jump = ids.length > columns ? columns : 1
    const offset =
      action === 'left'
        ? -1
        : action === 'right'
          ? 1
          : action === 'previous'
            ? -jump
            : action === 'next'
              ? jump
              : 0
    return { id: ids[wrap(index + offset, ids.length)] }
  }
  if (action === 'back')
    return { id: shelves[0].ids.includes(lib.home) ? lib.home : (shelves[0].ids[0] ?? '') }
  if (action === 'confirm') return { id }
  if (action === 'next' || action === 'previous') {
    const next =
      shelves[wrap(shelves.indexOf(shelf) + (action === 'next' ? 1 : -1), shelves.length)]
    const remembered = { ...lib.remembered, [shelf.key]: id }
    const target = remembered[next.key]
    return {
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
  return { ...focus, id: ids[dest] }
}

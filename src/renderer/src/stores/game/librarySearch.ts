import type { gameDoc } from '@appTypes/models'

type Metadata = gameDoc['metadata']

function normalize(text: string): string {
  return text.normalize('NFKC').toLowerCase()
}

function compact(text: string): string {
  return normalize(text).replace(/[\s\p{P}]/gu, '')
}

// Game store edits replace the document. Keying by metadata lets a changed
// title invalidate its own search text without retaining old documents.
const index = new WeakMap<Metadata, string>()

function searchable(game: Metadata, literal: boolean): string {
  const cached = !literal && index.get(game)
  if (typeof cached === 'string') return cached

  const text = [
    game.name,
    game.originalName,
    game.sortName,
    game.genres,
    game.developers,
    game.publishers,
    game.releaseDate,
    game.tags,
    game.platforms
  ]
    .flat()
    .filter((value): value is string => typeof value === 'string')
    .map(literal ? normalize : compact)
    .join('\n')
  if (!literal) index.set(game, text)
  return text
}

// Preserve the caller's visibility and filter scope. Title separators are
// optional, and space-separated terms can refer to different fields.
export function searchLibrary(
  query: string,
  ids: readonly string[],
  metadata: (id: string) => Metadata | undefined
): string[] {
  const literal = normalize(query).trim()
  if (!literal) return [...ids]
  const terms = literal.split(/\s+/).map(compact).filter(Boolean)
  return ids.filter((id) => {
    const game = metadata(id)
    if (!game) return false
    const text = searchable(game, !terms.length)
    return terms.length ? terms.every((term) => text.includes(term)) : text.includes(literal)
  })
}

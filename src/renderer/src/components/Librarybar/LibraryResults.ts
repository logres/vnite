import { createContext, type RefObject, useContext, useMemo, useRef } from 'react'
import { filterGames, searchGames, useVisibleGameIds } from '~/stores/game'
import { useFilterStore } from './Filter/store'
import { useLibrarybarStore } from './store'

type Results = {
  mode: 'search' | 'filter' | null
  ids: string[]
  positions: RefObject<{ browse: number; filter: number }>
}
export const LibraryResults = createContext<Results | null>(null)

export function useLibraryResults(): Results {
  const results = useContext(LibraryResults)
  if (!results) throw new Error('Library results require the library layout')
  return results
}

// Sidebar, posters and batch selection use the same result set. Each view
// can still sort it independently. Typing doesn't rerun advanced filters.
export function useLibraryQuery(): Results {
  // The library stays mounted when its home page is replaced by game details.
  const positions = useRef({ browse: 0, filter: 0 })
  const visible = useVisibleGameIds()
  const filter = useFilterStore((state) => state.filter)
  const query = useLibrarybarStore((state) => state.query.trim())
  const revision = useLibrarybarStore((state) => state.revision)
  const filtered = useMemo(() => {
    const active = Object.keys(filter).length > 0
    return { active, ids: active ? filterGames(filter, visible) : visible }
  }, [visible, filter, revision])
  return useMemo<Results>(() => {
    if (query) return { mode: 'search', ids: searchGames(query, filtered.ids), positions }
    return { mode: filtered.active ? 'filter' : null, ids: filtered.ids, positions }
  }, [filtered, query])
}

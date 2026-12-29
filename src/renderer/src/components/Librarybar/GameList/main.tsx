import { useLibraryResults } from '../LibraryResults'
import { Collection } from './Collection'
import { PlayStatusGames } from './PlayStatusGames'
import { Others } from './Others'
import { Search } from './Search'

export function GameList({ selectedGroup }: { selectedGroup: string }): React.JSX.Element {
  const { mode } = useLibraryResults()
  if (mode) return <Search key={mode} />
  if (selectedGroup === 'collection') {
    return <Collection />
  }
  if (selectedGroup === 'record.playStatus') {
    return <PlayStatusGames />
  }

  return <Others fieldName={selectedGroup as any} />
}

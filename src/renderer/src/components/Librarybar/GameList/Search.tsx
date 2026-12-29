import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@ui/accordion'
import { ScrollArea } from '@ui/scroll-area'
import { useLayoutEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { GameSelectionProvider } from '~/components/GameBatchEditor/GameSelectionProvider'
import { LazyLoadComponent, trackWindowScroll } from 'react-lazy-load-image-component'
import { useConfigState } from '~/hooks'
import { sortGames } from '~/stores/game'
import { cn } from '~/utils'
import { GameNav } from '../GameNav'
import { useLibraryResults } from '../LibraryResults'
import { useLibrarybarStore } from '../store'
import { GroupSortSummary } from './GroupSortSummary'
import { PlaceHolder } from './PlaceHolder'

export function SearchComponent({
  scrollPosition
}: {
  scrollPosition: { x: number; y: number }
}): React.JSX.Element {
  const [sort] = useConfigState('game.gameList.sort')
  const { t } = useTranslation('game')
  const { mode, ids } = useLibraryResults()
  const games = sortGames(sort, ids)
  const query = useLibrarybarStore((s) => s.query.trim())
  const list = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const viewport = list.current?.querySelector<HTMLElement>('[data-slot="scroll-area-viewport"]')
    if (viewport) viewport.scrollTop = 0
  }, [query])
  return (
    <ScrollArea
      ref={list}
      id="library-search-results"
      className={cn('w-full h-full pr-3 -mr-3 pt-1 pb-1')}
      onKeyDown={(event) => {
        if (
          mode !== 'search' ||
          event.nativeEvent.isComposing ||
          event.altKey ||
          event.ctrlKey ||
          event.metaKey ||
          event.shiftKey
        )
          return
        if (!(event.target instanceof HTMLAnchorElement)) return
        if (!['ArrowDown', 'ArrowUp', 'Escape'].includes(event.key)) return
        event.preventDefault()
        const links = Array.from(
          event.currentTarget.querySelectorAll<HTMLAnchorElement>('[data-game-id] a')
        )
        const index = links.indexOf(event.target)
        if (event.key === 'Escape' || (index === 0 && event.key === 'ArrowUp')) {
          document.getElementById('library-search')?.focus()
          return
        }
        links[index + (event.key === 'ArrowDown' ? 1 : -1)]?.focus()
      }}
    >
      <Accordion
        type="multiple"
        defaultValue={['all']}
        className={cn('w-full text-xs flex flex-col gap-2')}
      >
        <AccordionItem value="all">
          <AccordionTrigger className={cn('text-xs p-1 pl-2')}>
            <div className={cn('flex flex-row items-center justify-start gap-1')}>
              <div className={cn('text-xs')}>{t(`list.${mode}.results`)}</div>
              <GroupSortSummary gameIds={games} sort={sort} />
            </div>
          </AccordionTrigger>
          <AccordionContent className={cn('rounded-none pt-1 flex flex-col gap-1')}>
            <GameSelectionProvider scopeId={`sidebar:${mode}`} orderedGameIds={games}>
              {!games.length && (
                <div className="text-center text-xs mt-2 text-muted-foreground">
                  {t('list.filter.noResults')}
                </div>
              )}
              {games.map((game, index) =>
                index === 0 && mode === 'search' ? (
                  <GameNav key={game} gameId={game} groupId={'0'} />
                ) : (
                  <LazyLoadComponent
                    key={game}
                    threshold={300}
                    scrollPosition={scrollPosition}
                    placeholder={<PlaceHolder gameId={game} groupId={'0'} />}
                  >
                    <GameNav key={game} gameId={game} groupId={'0'} />
                  </LazyLoadComponent>
                )
              )}
            </GameSelectionProvider>
          </AccordionContent>
        </AccordionItem>
      </Accordion>
    </ScrollArea>
  )
}
export const Search = trackWindowScroll(SearchComponent)

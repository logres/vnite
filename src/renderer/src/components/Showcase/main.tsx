import { useNavigate } from '@tanstack/react-router'
import { Button } from '@ui/button'
import { ScrollArea } from '@ui/scroll-area'
import { useLayoutEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { useLibraryResults } from '../Librarybar/LibraryResults'
import { useLibrarybarStore } from '../Librarybar/store'
import { useSelectAllGames } from '../Librarybar/useLibraryShortcut'
import { useGameScannerStore } from '~/pages/GameScannerManager/store'
import { useGameRegistry } from '~/stores/game'
import { cn } from '~/utils'
import { AllGames } from './AllGames'
import { Collections } from './Collections'
import { FilterSearchGames } from './FilterSearchGames'
import { RecentGames } from './RecentGames'
import { ScrollToTopButton } from './ScrollToTopButton'

export function Showcase(): React.JSX.Element {
  const { mode, ids, positions } = useLibraryResults()
  useSelectAllGames(ids)

  const { t } = useTranslation('game')
  const gameIds = useGameRegistry((state) => state.gameIds)
  const gamesLoaded = useGameRegistry((state) => state.gamesLoaded)
  const setEditingScanner = useGameScannerStore((state) => state.setEditingScanner)
  const scrollAreaRef = useRef<HTMLDivElement>(null)
  const navigate = useNavigate()
  const query = useLibrarybarStore((s) => s.query.trim())
  const lastMode = useRef(mode)
  useLayoutEffect(() => {
    const viewport = scrollAreaRef.current?.querySelector<HTMLElement>(
      '[data-slot="scroll-area-viewport"]'
    )
    if (!viewport) return
    // Router restoration covers Back, but searching changes the content of
    // the same route. Remember the list before its height collapses.
    const previous = lastMode.current
    lastMode.current = mode
    if (mode === 'search') {
      viewport.scrollTop = 0
      return
    }
    const key = mode ?? 'browse'
    if (previous !== mode) viewport.scrollTop = positions.current[key]
    const remember = (): void => {
      positions.current[key] = viewport.scrollTop
    }
    viewport.addEventListener('scroll', remember)
    return () => viewport.removeEventListener('scroll', remember)
  }, [mode, query, gamesLoaded, positions])

  if (!gamesLoaded) {
    return (
      <div className={cn('flex flex-col gap-1 items-center justify-center w-full h-full -mt-7')}>
        <div
          className={cn(
            'animate-spin w-8 h-8 border-2 border-primary border-t-transparent rounded-full'
          )}
        />
        <div className={cn('text-muted-foreground mt-2')}>{t('showcase.loadingGames')}</div>
      </div>
    )
  }

  let MainContent: React.JSX.Element
  if (mode) {
    MainContent = <FilterSearchGames />
  } else {
    MainContent = (
      <>
        <RecentGames />
        <Collections />
        <AllGames />
      </>
    )
  }

  return (
    <div className={cn('flex flex-col gap-3 h-full w-full bg-transparent')}>
      {gameIds.length !== 0 ? (
        <>
          <ScrollArea ref={scrollAreaRef} className={cn('w-full h-full')}>
            <div className={cn('pt-[18px] flex flex-col gap-3')}>{MainContent}</div>
          </ScrollArea>
          <ScrollToTopButton scrollAreaRef={scrollAreaRef} />
        </>
      ) : (
        // Show Welcome Message
        <div className={cn('flex flex-col gap-1 items-center justify-center w-full h-full -mt-7')}>
          <div>
            <span className={cn('icon-[mdi--gamepad-variant] w-[60px] h-[60px]')}></span>
          </div>
          <div className={cn('text-2xl font-bold -mt-2')}>{t('showcase.welcome')}</div>
          <Button
            variant={'outline'}
            className={cn('mt-4')}
            onClick={() => {
              navigate({ to: '/scanner' })
              setEditingScanner({
                id: null,
                isNew: true
              })
            }}
            size={'icon'}
          >
            <span className={cn('icon-[mdi--plus] w-5 h-5')}></span>
          </Button>
        </div>
      )}
    </div>
  )
}

import { isEqual } from 'lodash'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '~/components/ui/button'
import { ClearableInput } from '~/components/ui/input'
import { Nav } from '~/components/ui/nav'
import { Tooltip, TooltipContent, TooltipTrigger } from '~/components/ui/tooltip'
import { cn } from '~/utils'
import { Filter } from './Librarybar/Filter'
import { useFilterStore } from './Librarybar/Filter/store'
import { SortMenu } from './Librarybar/SortMenu'
import { useLibrarybarStore } from './Librarybar/store'
import { useLibraryShortcut } from './Librarybar/useLibraryShortcut'

export function LibraryTitlebarContent(): React.JSX.Element {
  const { t } = useTranslation('game')
  const query = useLibrarybarStore((state) => state.query)
  const setQuery = useLibrarybarStore((state) => state.setQuery)
  const input = useRef<HTMLInputElement>(null)
  useLibraryShortcut('f', () => {
    input.current?.focus()
    input.current?.select()
  })
  const filter = useFilterStore((state) => state.filter)
  const toggleFilterMenu = useFilterStore((state) => state.toggleFilterMenu)
  const clearFilter = useFilterStore((state) => state.clearFilter)

  const [isSortMenuOpen, setIsSortMenuOpen] = useState(false)
  const toggleSortMenu = (): void => {
    setIsSortMenuOpen(!isSortMenuOpen)
  }

  return (
    <div className="flex flex-row items-center min-w-0 gap-2 max-[960px]:gap-1">
      {/* Search Box */}
      <div className="relative group w-[250px] min-w-0">
        <ClearableInput
          ref={input}
          id="library-search"
          aria-label={t('librarybar.search.placeholder')}
          aria-description={t('librarybar.search.tooltip')}
          aria-keyshortcuts="Control+f"
          aria-controls={query.trim() ? 'library-search-results' : undefined}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (
              e.nativeEvent.isComposing ||
              e.keyCode === 229 ||
              e.ctrlKey ||
              e.metaKey ||
              e.altKey ||
              e.shiftKey
            )
              return
            if (e.key === 'Escape') {
              e.preventDefault()
              if (query) setQuery('')
              else input.current?.blur()
            } else if (query.trim() && (e.key === 'Enter' || e.key === 'ArrowDown')) {
              const first = document.querySelector<HTMLAnchorElement>(
                '#library-search-results [data-game-id] a'
              )
              if (!first) return
              e.preventDefault()
              if (e.key === 'ArrowDown') first.focus()
              else if (!e.repeat) first.click()
            }
          }}
          placeholder={t('librarybar.search.placeholder')}
          onClear={() => {
            setQuery('')
            input.current?.focus()
          }}
          className="h-[32px] min-h-0 "
          inputClassName="h-[32px] min-h-0 bg-background/50 border-0"
        />
        {!query && (
          <kbd
            aria-hidden="true"
            className="absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none rounded border border-foreground/15 px-1.5 py-0.5 text-[10px] text-muted-foreground group-focus-within:hidden max-[980px]:hidden"
          >
            Ctrl F
          </kbd>
        )}
      </div>
      {/* Home Button */}
      <Tooltip>
        <TooltipTrigger>
          <Nav variant="librarybar" to="/library/home" className="p-0 h-[32px] w-[32px]">
            <span className="icon-[mdi--home-outline] w-4 h-4"></span>
          </Nav>
        </TooltipTrigger>
        <TooltipContent side="bottom">{t('librarybar.home')}</TooltipContent>
      </Tooltip>

      {/* Collections Button */}
      <Tooltip>
        <TooltipTrigger>
          <Nav variant="librarybar" to="/library/collections" className="p-0 h-[32px] w-[32px]">
            <span className="icon-[mdi--collection] w-4 h-4"></span>
          </Nav>
        </TooltipTrigger>
        <TooltipContent side="bottom">{t('librarybar.collections')}</TooltipContent>
      </Tooltip>

      {/* Filter */}
      <div className="relative pl-3 max-[960px]:pl-0">
        <Filter>
          <Button
            onClick={toggleFilterMenu}
            variant="thirdary"
            size="icon"
            className="h-[32px] w-[32px]"
          >
            <span
              className={cn(
                isEqual(filter, {})
                  ? 'icon-[mdi--filter-variant] w-4 h-4'
                  : 'icon-[mdi--filter-variant-plus] w-4 h-4'
              )}
            ></span>
          </Button>
        </Filter>
        {!isEqual(filter, {}) && (
          <Button
            className={cn(
              'absolute -top-1 -right-1 w-[14px] h-[14px] p-0 items-center justify-center'
            )}
            onClick={clearFilter}
            variant={'thirdary'}
          >
            <span className={cn('icon-[mdi--close] w-[10px] h-[10px]')}></span>
          </Button>
        )}
      </div>

      {/* Sort Button */}
      <SortMenu isSortMenuOpen={isSortMenuOpen} setIsSortMenuOpen={setIsSortMenuOpen}>
        <Button
          onClick={toggleSortMenu}
          variant="thirdary"
          size="icon"
          className="h-[32px] w-[32px]"
        >
          <span className="icon-[mdi--sort] w-4 h-4"></span>
        </Button>
      </SortMenu>
    </div>
  )
}

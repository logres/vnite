import { NSFWBlurLevel } from '@appTypes/models'
import { useNavigate } from '@tanstack/react-router'
import { type CSSProperties, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { HoverCardAnimation } from '~/components/animations/HoverCard'
import { GameNavCM } from '~/components/contextMenu/GameNavCM'
import { AddCollectionDialog } from '~/components/dialog/AddCollectionDialog'
import { PlayTimeEditorDialog } from '~/components/Game/Config/ManageMenu/PlayTimeEditorDialog'
import { GamePropertiesDialog } from '~/components/Game/Config/Properties'
import { InformationDialog } from '~/components/Game/Overview/Information/InformationDialog'
import { CalculateStorageSizeDialog } from '~/components/Game/Overview/Record/CalculateStorageSizeDialog'
import { BatchGameNavCM } from '~/components/GameBatchEditor/BatchGameNavCM'
import { selectIsBatchMode, useGameBatchEditorStore } from '~/components/GameBatchEditor/store'
import { useGameSelection } from '~/components/GameBatchEditor/useGameSelection'
import { ContextMenu, ContextMenuTrigger } from '~/components/ui/context-menu'
import { GameImage } from '~/components/ui/game-image'
import { useConfigState, useGameState } from '~/hooks'
import { useRunningGames } from '~/pages/Library/store'
import { useGameRegistry } from '~/stores/game'
import { cn, navigateToGame } from '~/utils'
import { PlayButton } from './PlayButton'
import './featured.css'

export function BigGamePoster({
  gameId,
  groupId,
  className,
  featured = false,
  showRemoveFromRecent = false
}: {
  gameId: string
  groupId?: string
  className?: string
  featured?: boolean
  showRemoveFromRecent?: boolean
}): React.JSX.Element {
  const navigate = useNavigate()
  const gameData = useGameRegistry((state) => state.gameMetaIndex[gameId])
  const runningGames = useRunningGames((state) => state.runningGames)
  const [playTime] = useGameState(gameId, 'record.playTime')
  const [gameName] = useGameState(gameId, 'metadata.name')
  const [nsfw] = useGameState(gameId, 'apperance.nsfw')
  const [nsfwBlurLevel] = useConfigState('appearances.nsfwBlurLevel')
  const [isAddCollectionDialogOpen, setIsAddCollectionDialogOpen] = useState(false)
  const [isPlayTimeEditorDialogOpen, setIsPlayTimeEditorDialogOpen] = useState(false)
  const [isInformationDialogOpen, setIsInformationDialogOpen] = useState(false)
  const [isPropertiesDialogOpen, setIsPropertiesDialogOpen] = useState(false)
  const [isStorageSizeDialogOpen, setIsStorageSizeDialogOpen] = useState(false)
  const [showPlayButtonOnPoster] = useConfigState('appearances.showcase.showPlayButtonOnPoster')
  const { t } = useTranslation('game')

  const name = gameData?.name ?? ''
  const stringToBase64 = (str: string): string =>
    btoa(String.fromCharCode(...new TextEncoder().encode(str)))
  const obfuscatedName = stringToBase64(name).slice(0, name.length)
  const hideTitle = nsfw && nsfwBlurLevel >= NSFWBlurLevel.BlurImageAndTitle
  const blur = nsfw && nsfwBlurLevel >= NSFWBlurLevel.BlurImage
  const [ratio, setRatio] = useState(16 / 9)
  const measure = featured
    ? (image: HTMLImageElement): void => {
        if (image.naturalWidth && image.naturalHeight)
          setRatio(image.naturalWidth / image.naturalHeight)
      }
    : undefined
  const posterImageClassName = cn(
    'cursor-pointer select-none bg-accent/30',
    featured ? 'w-full h-full' : 'h-[222px] aspect-[3/2] rounded-lg',
    className
  )
  const titleFallback = featured ? (
    <GameImage
      gameId={gameId}
      type="cover"
      onUpdated={measure}
      fit="contain"
      className="w-full h-full"
      blur={blur}
      blurType="bigposter"
      initialMask
      fallback={<div className="w-full h-full bg-muted" />}
    />
  ) : (
    <div
      className={cn(
        'w-[333px] aspect-[3/2] cursor-pointer object-cover flex items-center justify-center font-bold bg-muted/50',
        className
      )}
    >
      {hideTitle ? t('bigPicture.private') : gameName}
    </div>
  )

  // Batch selection state and shared range-selection handling
  const isSelected = useGameBatchEditorStore((state) => !!state.selectedGamesMap[gameId])
  const isBatchMode = useGameBatchEditorStore(selectIsBatchMode)

  // Modifier clicks select games; normal clicks keep the existing navigation.
  const { handleSelect, handleGameClick } = useGameSelection(gameId, {
    onNormalClick: () => navigateToGame(navigate, gameId, groupId || 'all')
  })

  return (
    <ContextMenu>
      <div className="relative">
        <ContextMenuTrigger className={cn('')}>
          <div
            className="flex flex-col items-center justify-center gap-[8px] cursor-pointer group"
            onClick={handleGameClick}
          >
            <div
              className={cn(
                'rounded-lg shadow-md',
                'transition-shadow duration-300 ease-in-out',
                isSelected
                  ? 'ring-2 ring-primary'
                  : 'ring-0 ring-border group-hover:ring-2 group-hover:ring-primary',
                'relative overflow-hidden group',
                featured && 'library-feature bg-card text-card-foreground'
              )}
              data-portrait={featured && ratio < 1.25 ? true : undefined}
              style={featured ? ({ '--art-ratio': ratio } as CSSProperties) : undefined}
            >
              <HoverCardAnimation
                className={featured ? 'library-feature-art rounded-none' : undefined}
                imageConfig={featured ? { scale: { initial: 1, hover: 1 } } : undefined}
              >
                <GameImage
                  gameId={gameId}
                  type={featured ? 'background' : 'wideCover'}
                  variant={featured ? undefined : 'preview'}
                  onUpdated={measure}
                  fit={featured ? 'contain' : 'cover'}
                  forceSmartCrop={!featured}
                  blur={blur}
                  initialMask={true}
                  blurType="bigposter"
                  className={posterImageClassName}
                  fallback={
                    <GameImage
                      gameId={gameId}
                      type={featured ? 'wideCover' : 'background'}
                      variant={featured ? undefined : 'preview'}
                      onUpdated={measure}
                      fit={featured ? 'contain' : 'cover'}
                      forceSmartCrop={!featured}
                      blur={blur}
                      initialMask={true}
                      blurType="bigposter"
                      className={posterImageClassName}
                      fallback={titleFallback}
                    />
                  }
                />
              </HoverCardAnimation>

              {featured && (
                <div className="library-feature-caption flex items-center justify-between gap-5">
                  <div className="min-w-0">
                    <h2 className="text-[clamp(1.22rem,3.6cqw,2.45rem)] leading-tight font-semibold line-clamp-2 [overflow-wrap:anywhere] text-balance">
                      {hideTitle ? t('bigPicture.private') : gameName}
                    </h2>
                    {!hideTitle && <GameByline gameId={gameId} playTime={playTime} />}
                  </div>
                  {showPlayButtonOnPoster && !isBatchMode && (
                    <div className="shrink-0">
                      <PlayButton
                        type={runningGames.includes(gameId) ? 'stop' : 'play'}
                        gameId={gameId}
                        groupId={groupId}
                      />
                    </div>
                  )}
                </div>
              )}
              {/* Hover overlay */}
              <div
                className={cn(
                  'absolute inset-x-0 bottom-0 h-full',
                  featured ? 'pointer-events-none' : 'bg-accent/50',
                  'transition-opacity duration-300 ease-in-out',
                  'flex flex-col p-[10px] text-accent-foreground',
                  isSelected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100',
                  'overflow-hidden'
                )}
              >
                {/* Multi-select dot */}
                <div
                  className={cn(
                    'absolute pointer-events-auto left-2 top-2 shadow-md z-20 rounded-full w-4 h-4 flex items-center justify-center cursor-pointer',
                    'transition-colors duration-200',
                    isSelected
                      ? 'bg-primary text-primary-foreground'
                      : 'bg-muted/70 hover:bg-muted/90'
                  )}
                  onClick={handleSelect}
                >
                  {isSelected && <span className="icon-[mdi--check] w-3 h-3" />}
                </div>

                {!featured && (
                  <>
                    {/* Play button */}
                    <div className="absolute inset-0 flex items-center justify-center flex-grow">
                      {showPlayButtonOnPoster && (
                        <PlayButton
                          type={runningGames.includes(gameId) ? 'stop' : 'play'}
                          gameId={gameId}
                          groupId={groupId}
                        />
                      )}
                    </div>

                    {/* Game info */}
                    <div className="flex flex-col gap-2 mt-auto text-xs font-semibold select-none">
                      {/* Play time */}
                      <div className="flex flex-row items-center justify-start gap-2">
                        <span className="icon-[mdi--access-time] w-4 h-4"></span>
                        <div>
                          {playTime
                            ? t('utils:format.gameTime', { time: playTime })
                            : t('showcase.gameCard.noPlayRecord')}
                        </div>
                      </div>

                      {/* Last run time */}
                      <div className="flex flex-row items-center justify-start gap-2">
                        <span className="icon-[mdi--calendar-blank-outline] w-4 h-4"></span>
                        <div>
                          {gameData?.lastRunDate
                            ? t('utils:format.niceDate', {
                                date: new Date(gameData.lastRunDate)
                              })
                            : t('showcase.gameCard.neverRun')}
                        </div>
                      </div>
                    </div>
                  </>
                )}
              </div>
            </div>

            {!featured && (
              <div className="text-xs cursor-pointer select-none text-foreground hover:underline decoration-foreground truncate w-[333px] text-center">
                {hideTitle ? (
                  <>
                    <span className="block group-hover:hidden truncate">{obfuscatedName}</span>
                    <span className="hidden group-hover:block truncate">{name}</span>
                  </>
                ) : (
                  name
                )}
              </div>
            )}
          </div>
        </ContextMenuTrigger>
      </div>

      {/* Switch context menu based on batch mode */}
      {isBatchMode ? (
        <BatchGameNavCM openAddCollectionDialog={() => setIsAddCollectionDialogOpen(true)} />
      ) : (
        <GameNavCM
          gameId={gameId}
          openAddCollectionDialog={() => setIsAddCollectionDialogOpen(true)}
          openInformationEditorDialog={() => setIsInformationDialogOpen(true)}
          openPlayTimeEditorDialog={() => setIsPlayTimeEditorDialogOpen(true)}
          openStorageSizeEditorDialog={() => setIsStorageSizeDialogOpen(true)}
          openPropertiesDialog={() => setIsPropertiesDialogOpen(true)}
          showRemoveFromRecent={showRemoveFromRecent}
        />
      )}

      {isAddCollectionDialogOpen && (
        <AddCollectionDialog gameIds={[gameId]} setIsOpen={setIsAddCollectionDialogOpen} />
      )}
      {isInformationDialogOpen && (
        <InformationDialog
          gameId={gameId}
          isOpen={isInformationDialogOpen}
          setIsOpen={setIsInformationDialogOpen}
        />
      )}
      {isPlayTimeEditorDialogOpen && (
        <PlayTimeEditorDialog gameId={gameId} setIsOpen={setIsPlayTimeEditorDialogOpen} />
      )}
      {isPropertiesDialogOpen && (
        <GamePropertiesDialog
          gameId={gameId}
          isOpen={isPropertiesDialogOpen}
          setIsOpen={setIsPropertiesDialogOpen}
        />
      )}
      {isStorageSizeDialogOpen && (
        <CalculateStorageSizeDialog
          gameId={gameId}
          isOpen={isStorageSizeDialogOpen}
          setIsOpen={setIsStorageSizeDialogOpen}
        />
      )}
    </ContextMenu>
  )
}

function GameByline({
  gameId,
  playTime
}: {
  gameId: string
  playTime: number
}): React.JSX.Element | null {
  const { t } = useTranslation('game')
  const [developers] = useGameState(gameId, 'metadata.developers')
  const [release] = useGameState(gameId, 'metadata.releaseDate')
  const details = [
    developers?.[0],
    release?.match(/^\d{4}/)?.[0],
    playTime > 0 ? t('bigPicture.played', { time: playTime }) : ''
  ].filter(Boolean)
  return details.length ? (
    <div className="mt-2 truncate text-sm opacity-80">{details.join('  ·  ')}</div>
  ) : null
}

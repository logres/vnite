import { useId } from 'react'
import { useTranslation } from 'react-i18next'
import {
  DEFAULT_TOUCH_GESTURES,
  type TouchGestureProfile,
  type TouchGestureAction
} from '@appTypes/models'
import { useGameLocalState, useConfigLocalState } from '~/hooks'
import { Button } from '~/components/ui/button'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '~/components/ui/select'
import { Switch } from '~/components/ui/switch'

const controls = [
  ['swipeUp', 'icon-[mdi--gesture-swipe-up]'],
  ['swipeDown', 'icon-[mdi--gesture-swipe-down]'],
  ['twoFingerTap', 'icon-[mdi--gesture-two-tap]']
] as const

export function GestureFields({
  value,
  onChange
}: {
  value: TouchGestureProfile
  onChange: (profile: TouchGestureProfile) => void
}): React.JSX.Element {
  const { t } = useTranslation('game', { keyPrefix: 'detail.properties.launcher.touch' })
  const labels: Record<TouchGestureAction, string> = {
    off: t('off'),
    wheelUp: t('wheelUp'),
    wheelDown: t('wheelDown'),
    rightClick: t('rightClick'),
    pageUp: 'Page Up',
    pageDown: 'Page Down',
    backspace: 'Backspace',
    escape: 'Esc'
  }
  return (
    <div className="col-span-2 grid grid-cols-[repeat(auto-fit,minmax(136px,1fr))] gap-3 rounded-lg border bg-muted/30 p-3">
      {controls.map(([name, icon]) => (
        <div key={name} className="flex min-w-0 flex-col gap-2">
          <div className="flex items-center gap-1.5 text-sm">
            <span aria-hidden="true" className={`${icon} size-5 shrink-0 text-primary`} />
            {t(name)}
          </div>
          <Select
            value={value[name]}
            onValueChange={(action) => {
              if (Object.hasOwn(labels, action)) onChange({ ...value, [name]: action })
            }}
          >
            <SelectTrigger
              data-game-gesture={name}
              aria-label={t(name)}
              className="w-full bg-background"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {Object.entries(labels).map(([key, label]) => (
                <SelectItem key={key} value={key}>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      ))}
    </div>
  )
}

export function GameTouchSettings({
  gameId,
  path,
  viaTracker = false,
  manualOnly = false
}: {
  gameId: string
  path: string
  viaTracker?: boolean
  manualOnly?: boolean
}): React.JSX.Element {
  const { t } = useTranslation('game', { keyPrefix: 'detail.properties.launcher.touch' })
  const [saved, save] = useGameLocalState(gameId, 'launcher.touchGestures')
  const [defaults] = useConfigLocalState('game.launcher.touchGestures')
  const [engine] = useGameLocalState(gameId, 'launcher.kirikiriTouch')
  const hint = useId()
  const inherits = saved == null && engine !== 'native' && !manualOnly
  const matches = saved?.path === path && (saved.viaTracker === true) === viaTracker
  const value = matches ? saved : (inherits && defaults) || DEFAULT_TOUCH_GESTURES
  const update = (profile: TouchGestureProfile): void => {
    void save({ ...profile, path, ...(viaTracker ? { viaTracker: true } : {}) })
  }
  if (!path) {
    return (
      <>
        <div className="whitespace-nowrap select-none">{t('gestures')}</div>
        <div data-gesture-tracker-hint="" className="text-xs text-muted-foreground">
          {t('trackerHint')}
        </div>
      </>
    )
  }
  return (
    <>
      <div className="whitespace-nowrap select-none">{t('gestures')}</div>
      <div className="flex items-center gap-3">
        <Switch
          data-game-gestures=""
          aria-label={t('gestures')}
          aria-describedby={hint}
          checked={value.enabled}
          onCheckedChange={(enabled) => update({ ...value, enabled })}
        />
        <span id={hint} className="flex-1 text-xs text-muted-foreground">
          {inherits && defaults?.enabled ? t('inherited') : t('gestureHint')}
        </span>
        {saved && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={t('reset')}
            title={t('reset')}
            data-gesture-reset=""
            onClick={() => void save(null)}
          >
            <span aria-hidden="true" className="icon-[mdi--restore] size-4" />
          </Button>
        )}
      </div>
      {value.enabled && <GestureFields value={value} onChange={update} />}
    </>
  )
}

import { useId } from 'react'
import { useTranslation } from 'react-i18next'
import { DEFAULT_TOUCH_GESTURES } from '@appTypes/models'
import { Card, CardContent, CardHeader, CardTitle } from '@ui/card'
import { Switch } from '@ui/switch'
import { useConfigLocalState } from '~/hooks'
import { GestureFields } from '~/components/Game/Config/Properties/Launcher/GameTouchSettings'

export function GestureDefaults(): React.JSX.Element {
  const { t } = useTranslation('game', { keyPrefix: 'detail.properties.launcher.touch' })
  const [saved, save] = useConfigLocalState('game.launcher.touchGestures')
  const value = saved ?? DEFAULT_TOUCH_GESTURES
  const hint = useId()

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center justify-between gap-3">
          {t('library')}
          <Switch
            data-gesture-defaults=""
            aria-label={t('library')}
            aria-describedby={hint}
            checked={value.enabled}
            onCheckedChange={(enabled) => void save({ ...value, enabled })}
          />
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <p id={hint} className="text-sm text-muted-foreground">
          {t('libraryHint')}
        </p>
        {value.enabled && (
          <GestureFields value={value} onChange={(profile) => void save(profile)} />
        )}
      </CardContent>
    </Card>
  )
}

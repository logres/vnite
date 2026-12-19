import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { ipcManager } from '~/app/ipc'
import { Button } from '~/components/ui/button'
import { Input } from '~/components/ui/input'
import { Card, CardContent, CardHeader, CardTitle } from '~/components/ui/card'
import { useGameLocalState, useGameState } from '~/hooks'
import { themeSource } from '~/components/BigPicture/themeSource'

export function ThemeSong({ gameId }: { gameId: string }): React.JSX.Element {
  const { t } = useTranslation('game')
  const [song, setSong] = useGameState(gameId, 'metadata.themeSong')
  const [audio, setAudio] = useGameLocalState(gameId, 'path.themeAudio')
  const label = t('bigPicture.audio')
  async function saveAudio(value: string): Promise<void> {
    if (value && !themeSource(value)) {
      toast.error(t('bigPicture.invalid'))
      return
    }
    await setAudio(value)
  }
  async function select(): Promise<void> {
    const file = await ipcManager.invoke('system:select-path-dialog', ['openFile'])
    if (file) await saveAudio(file)
  }
  return (
    <Card className="col-span-2">
      <CardHeader>
        <CardTitle>{t('bigPicture.song')}</CardTitle>
      </CardHeader>
      <CardContent className="grid grid-cols-2 gap-2">
        {(['title', 'artist'] as const).map((key) => {
          const name = key === 'title' ? t('bigPicture.song') : t('bigPicture.artist')
          return (
            <Input
              key={key}
              aria-label={name}
              placeholder={name}
              defaultValue={song?.[key] ?? ''}
              onBlur={(event) => {
                const value = event.target.value.trim()
                if (value !== (song?.[key] ?? ''))
                  void setSong({ title: '', artist: '', ...song, [key]: value, source: undefined })
              }}
            />
          )
        })}
        <div className="col-span-2 flex gap-2">
          <Input
            key={audio}
            aria-label={label}
            placeholder={label}
            defaultValue={audio ?? ''}
            onBlur={(event) => {
              const value = event.target.value.trim()
              if (value !== (audio ?? '')) {
                if (value && !themeSource(value)) event.target.value = audio ?? ''
                void saveAudio(value)
              }
            }}
          />
          <Button variant="outline" size="icon" aria-label={label} title={label} onClick={select}>
            <span className="icon-[mdi--folder-music-outline] size-5" />
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}

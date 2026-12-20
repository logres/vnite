import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import menuUrl from '../../../assets/elementary.ogg?url'
import { getGameLocalStore, getGameStore } from '~/stores/game'
import { createMenuMusic } from './menuMusic'
import { themeSource } from './themeSource'

type Props = {
  id: string
  muted: boolean
  toggle: () => void
  suspended: boolean
  leaving: boolean
  grid: boolean
}

export function ThemePreview({
  id,
  muted,
  toggle,
  suspended,
  leaving,
  grid
}: Props): React.JSX.Element | null {
  const { t } = useTranslation('game')
  // Switch store subscriptions immediately, without remounting the audio controller.
  const useSongStore = getGameStore(id)
  const useFileStore = getGameLocalStore(id)
  const song = useSongStore((state) => state.getValue('metadata.bgm'))
  const file = useFileStore((state) => state.getValue('path.bgmAudio'))
  const source = themeSource(file)
  const [playing, setPlaying] = useState<'menu' | 'game'>()
  const [player] = useState(() => createMenuMusic(menuUrl, setPlaying))
  const allowed = !muted && !suspended && !leaving
  const selection = useRef({ allowed, source })

  useLayoutEffect(() => {
    selection.current = { allowed, source }
    if (leaving && !muted && !suspended) player.leave()
    else player.setSelection(allowed && !document.hidden && document.hasFocus(), source)
  }, [allowed, source, player, leaving, muted, suspended])

  useEffect(() => {
    function refresh(): void {
      const { allowed, source } = selection.current
      player.setSelection(allowed && !document.hidden && document.hasFocus(), source)
    }
    window.addEventListener('focus', refresh)
    window.addEventListener('blur', player.stop)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      window.removeEventListener('focus', refresh)
      window.removeEventListener('blur', player.stop)
      document.removeEventListener('visibilitychange', refresh)
      player.stop()
    }
  }, [player])

  if (grid) return null
  const label = t(muted ? 'bigPicture.unmute' : 'bigPicture.mute')
  const track =
    playing === 'menu' || !source
      ? t('bigPicture.menuMusic')
      : [song?.title, song?.artist].filter(Boolean).join(' · ')
  return (
    <button
      type="button"
      className="bp-theme"
      aria-label={label}
      aria-keyshortcuts="M"
      title={[track, label + ' (M / R3)'].filter(Boolean).join('\n')}
      onClick={toggle}
    >
      <span
        className={
          muted
            ? 'icon-[mdi--volume-off]'
            : playing
              ? 'icon-[mdi--music-note]'
              : 'icon-[mdi--volume-medium]'
        }
      />
    </button>
  )
}

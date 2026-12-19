import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useGameState, useGameLocalState } from '~/hooks'
import { themeSource } from './themeSource'

type Props = { id: string; muted: boolean; toggle: () => void; suspended: boolean; grid: boolean }

export function ThemePreview({
  id,
  muted,
  toggle,
  suspended,
  grid
}: Props): React.JSX.Element | null {
  const { t } = useTranslation('game')
  const [song] = useGameState(id, 'metadata.themeSong')
  const [file] = useGameLocalState(id, 'path.themeAudio')
  const source = themeSource(file)
  const [playing, setPlaying] = useState(false)
  useEffect(() => {
    setPlaying(false)
    if (!source || muted || suspended) return
    const url = source
    let delay: number, ramp: number, timeout: number
    let current: HTMLAudioElement | undefined
    function stop(): void {
      window.clearTimeout(delay)
      window.clearInterval(ramp)
      window.clearTimeout(timeout)
      const audio = current
      current = undefined
      if (!audio) return
      audio.onended = null
      audio.onerror = null
      audio.pause()
      audio.removeAttribute('src')
      audio.load()
      setPlaying(false)
    }
    function start(): void {
      if (document.hidden || !document.hasFocus()) return
      const audio = new Audio()
      current = audio
      audio.volume = 0
      audio.onended = stop
      audio.onerror = stop
      audio.src = url
      timeout = window.setTimeout(stop, 10000)
      void audio
        .play()
        .then(() => {
          if (current !== audio) return
          setPlaying(true)
          window.clearTimeout(timeout)
          timeout = window.setTimeout(stop, 31000)
          ramp = window.setInterval(() => {
            const end = Number.isFinite(audio.duration) ? Math.min(audio.duration, 30) : 30
            const at = audio.currentTime
            if (at >= end) stop()
            else audio.volume = 0.18 * Math.min(1, at / 1.2, (end - at) / 1.5)
          }, 50)
        })
        .catch(() => {
          if (current === audio) stop()
        })
    }
    function schedule(): void {
      stop()
      if (!document.hidden && document.hasFocus()) delay = window.setTimeout(start, 1600)
    }
    schedule()
    window.addEventListener('focus', schedule)
    window.addEventListener('blur', stop)
    document.addEventListener('visibilitychange', schedule)
    return () => {
      window.removeEventListener('focus', schedule)
      window.removeEventListener('blur', stop)
      document.removeEventListener('visibilitychange', schedule)
      stop()
    }
  }, [muted, source, suspended])
  if (!source || grid) return null
  const label = t(muted ? 'bigPicture.unmute' : 'bigPicture.mute')
  return (
    <button
      type="button"
      className="bp-theme"
      aria-label={label}
      aria-keyshortcuts="M"
      title={[[song?.title, song?.artist].filter(Boolean).join(' · '), label + ' (M / R3)']
        .filter(Boolean)
        .join('\n')}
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

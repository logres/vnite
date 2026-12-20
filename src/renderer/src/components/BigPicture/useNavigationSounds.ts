import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import url from '../../../assets/navigation.wav?url'
import {
  createNavigationAudio,
  nextLevel,
  soundLevel,
  type Cue,
  type NavigationAudio,
  type SoundLevel
} from './navigationSound'

const setting = 'bigPicture.effects'

export function useNavigationSounds(
  active: boolean,
  musicMuted: boolean,
  hover: string
): { level: SoundLevel; cycle: () => void; play: (cue: Cue) => void } {
  const [level, setLevel] = useState(() => soundLevel(localStorage.getItem(setting), musicMuted))
  const player = useRef<NavigationAudio | null>(null)
  const enabled = active && level !== 'off'
  const play = useCallback((cue: Cue) => player.current?.play(cue, level), [level])

  useLayoutEffect(() => {
    // Respect the previous music mute on upgrade. After the first real entry
    // the two controls are independent, including across restarts.
    if (active && !localStorage.getItem(setting)) localStorage.setItem(setting, level)
  }, [active, level])

  useLayoutEffect(() => {
    if (!enabled) return
    function stop(): void {
      player.current?.close()
      player.current = null
    }
    function refresh(): void {
      if (document.hidden || !document.hasFocus()) return stop()
      try {
        player.current ??= createNavigationAudio(url)
      } catch {
        // Keep the library usable on devices without a Web Audio output.
      }
    }
    refresh()
    window.addEventListener('focus', refresh)
    window.addEventListener('blur', stop)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      window.removeEventListener('focus', refresh)
      window.removeEventListener('blur', stop)
      document.removeEventListener('visibilitychange', refresh)
      stop()
    }
  }, [enabled])

  useEffect(() => {
    if (!enabled || !hover) return
    // Ignore the tiles a pointer simply crosses en route to another game.
    const timer = window.setTimeout(() => play('hover'), 75)
    return () => window.clearTimeout(timer)
  }, [enabled, hover, play])

  const previous = useRef(level)
  useLayoutEffect(() => {
    if (level !== previous.current) play('level')
    previous.current = level
  }, [level, play])
  function cycle(): void {
    const next = nextLevel(level)
    localStorage.setItem(setting, next)
    setLevel(next)
  }
  return { level, cycle, play }
}

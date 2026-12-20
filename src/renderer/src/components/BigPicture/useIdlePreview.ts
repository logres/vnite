import { startTransition, useEffect, useState } from 'react'
import { ipcManager } from '~/app/ipc'
import { useRunningGames } from '~/pages/Library/store'
import { useGameRegistry } from '~/stores/game'
import { useBackupStore } from '~/stores/utils'
import { schedulePreview } from './transition'

// A quiet interval avoids following every game while browsing the sidebar.
// An actual open never waits for this job, even if there is no idle time.
export function useIdlePreview(open: boolean, game: string): boolean {
  const loaded = useGameRegistry((s) => s.gamesLoaded)
  const playing = useRunningGames((s) => s.runningGames.length > 0)
  const backup = useBackupStore((s) => s.isBackingUp)
  const [visible, setVisible] = useState(false)
  const enabled = visible && !open && loaded && !playing && !backup
  const [prepared, setPrepared] = useState<string>()

  useEffect(() => {
    let initial = true
    const stop = ipcManager.on('window:visibility-changed', (_, value) => {
      initial = false
      setVisible(value)
    })
    void ipcManager.invoke('window:is-visible').then(
      (value) => {
        if (initial) setVisible(value)
      },
      () => {} // Preloading is optional. A normal open is always available.
    )
    return () => {
      initial = false
      stop()
    }
  }, [])

  useEffect(() => {
    setPrepared(undefined)
    if (!enabled) return
    let cancel: (() => void) | undefined
    function schedule(): void {
      cancel?.()
      if (document.hidden) {
        setPrepared(undefined)
        return
      }
      cancel = schedulePreview(window, () => {
        if (!document.hidden) startTransition(() => setPrepared(game))
      })
    }
    schedule()
    document.addEventListener('visibilitychange', schedule)
    return () => {
      cancel?.()
      document.removeEventListener('visibilitychange', schedule)
    }
  }, [enabled, game])
  return enabled && prepared === game
}

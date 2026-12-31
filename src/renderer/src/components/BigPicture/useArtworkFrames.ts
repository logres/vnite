import type { ArtworkFrame, ArtworkFrames } from '@appTypes/artworkFrame'
import { useEffect, useState } from 'react'
import { ipcManager } from '~/app/ipc'
import { getGameStore } from '~/stores/game'

type Background = { _attachments?: Record<string, { digest?: string }> }

export function artworkDigest(id: string, kind: 'background' | 'logo'): string | undefined {
  const game = getGameStore(id).getState().getData() as Background | null
  return game?._attachments?.[`images/${kind}.webp`]?.digest
}

// Read once per visit, never during controller repeats. A newer CLI update
// takes precedence over an in-flight initial read.
export function useArtworkFrames(): (id: string) => ArtworkFrame | undefined {
  const [frames, setFrames] = useState<ArtworkFrames>({})
  useEffect(() => {
    let initial = true
    const stop = ipcManager.on('window:artwork-frames-changed', (_, value) => {
      initial = false
      setFrames(value)
    })
    void ipcManager.invoke('window:artwork-frames').then(
      (value) => {
        if (initial) setFrames(value)
      },
      () => {} // A malformed or unreadable file leaves automatic framing intact.
    )
    return () => {
      initial = false
      stop()
    }
  }, [])

  return (id) => {
    if (!Object.hasOwn(frames, id)) return
    const digest = artworkDigest(id, 'background')
    return digest && frames[id].background === digest ? frames[id] : undefined
  }
}

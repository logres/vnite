import { useState } from 'react'
import { useConfigState } from '~/hooks'
import { getGameStore } from '~/stores/game'
import { artworkSession, useAttachmentStore } from '~/stores/useAttachmentStore'
import { createAttachmentUrl } from '~/utils'
import { measureWordmark } from './wordmark'
import { artworkDigest } from './useArtworkFrames'

type TitleArt = {
  dark: boolean
  portrait: boolean
  frame: React.CSSProperties
  image: React.CSSProperties
}

function frameWordmark(image: HTMLImageElement): TitleArt | undefined {
  const { naturalWidth: w, naturalHeight: h } = image
  const scale = Math.min(1, 192 / Math.max(w, h))
  const canvas = document.createElement('canvas')
  const width = (canvas.width = Math.max(1, Math.round(w * scale)))
  const height = (canvas.height = Math.max(1, Math.round(h * scale)))
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) return
  context.drawImage(image, 0, 0, width, height)
  const box = measureWordmark(context.getImageData(0, 0, width, height))
  if (!box) return

  // Clip the original image, never the downsample. Keep its natural detail on a TV.
  const visibleWidth = w * (box.width / width)
  const ratio = visibleWidth / (h * (box.height / height))
  return {
    dark: box.dark,
    portrait: ratio < 1,
    frame: {
      '--bp-ratio': ratio,
      maxWidth: visibleWidth + 'px'
    } as React.CSSProperties,
    image: {
      left: (-100 * box.left) / box.width + '%',
      top: (-100 * box.top) / box.height + '%',
      width: (100 * width) / box.width + '%',
      height: (100 * height) / box.height + '%'
    }
  }
}

export function GameWordmark({ id }: { id: string }): React.JSX.Element | null {
  const name = 'images/logo.webp'
  const info = useAttachmentStore((s) => s.attachments.game?.[id]?.[name])
  const [show] = useConfigState('appearances.gameDetail.showLogo')
  const visible = getGameStore(id)((s) => s.getValue('apperance.logo.visible'))
  if (
    !show ||
    !visible ||
    info?.error ||
    !artworkDigest(id, 'logo') ||
    !artworkDigest(id, 'background')
  )
    return null
  const src = createAttachmentUrl('game', id, name, info?.timestamp ?? artworkSession)
  return <Wordmark key={src} src={src} />
}

function Wordmark({ src }: { src: string }): React.JSX.Element | null {
  const [art, setArt] = useState<TitleArt | null>()
  if (art === null) return null

  return (
    <span
      aria-hidden="true"
      className="bp-wordmark"
      data-ready={!!art}
      data-dark={art?.dark}
      data-portrait={art?.portrait}
      style={art?.frame}
    >
      <img
        src={src}
        alt=""
        decoding="async"
        draggable={false}
        style={art?.image}
        onError={() => setArt(null)}
        onLoad={async (event) => {
          const image = event.currentTarget
          try {
            await image.decode()
            if (image.isConnected) setArt(frameWordmark(image) ?? null)
          } catch {
            setArt(null)
          }
        }}
      />
    </span>
  )
}

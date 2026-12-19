import { GameImage } from '@ui/game-image'
import { useEffect, useLayoutEffect, useState } from 'react'
import { sampleArtwork } from './artwork'

type Source = 'cover' | 'background' | 'wideCover'
const posters: Source[] = ['cover', 'background', 'wideCover']
const scenery: Source[] = ['background', 'wideCover', 'cover']

export function GameArtwork({
  id,
  mode,
  grid = false,
  onReady
}: {
  id: string
  mode: 'tile' | 'poster' | 'scenery'
  grid?: boolean
  onReady?: () => void
}): React.JSX.Element {
  const [img, setImg] = useState<HTMLImageElement | null>(null)
  useLayoutEffect(() => {
    if (!img || mode !== 'scenery') return
    const position = (): void => {
      const value = sampleArtwork(img, grid)
      if (value) img.style.setProperty('--bp-position', value)
    }
    position()
    window.addEventListener('resize', position)
    return () => window.removeEventListener('resize', position)
  }, [grid, img, mode])
  const sources = mode === 'scenery' ? scenery : posters
  const picture = sources.reduceRight<React.ReactNode>(
    (fallback, type) => (
      <GameImage
        key={type}
        gameId={id}
        type={type}
        fit={mode === 'poster' ? 'contain' : 'cover'}
        alt=""
        decoding="async"
        draggable={false}
        className="bp-image"
        onLoad={(event) => {
          setImg(event.currentTarget)
          onReady?.()
        }}
        onError={() => setImg(null)}
        fallback={fallback}
      />
    ),
    null
  )
  return (
    <div className="bp-artwork" data-ready={!!img}>
      {picture}
    </div>
  )
}

// Avoid decoding intermediate UHD images when scrolling quickly. Keep the previous
// frame during decode, with a deadline so missing artwork never sticks around.
export function Backdrop({
  id,
  poster,
  grid
}: {
  id: string
  poster: boolean
  grid: boolean
}): React.JSX.Element {
  const [requested, setRequested] = useState(id)
  const [shown, setShown] = useState('')
  useEffect(() => {
    if (id === requested) return
    const timer = setTimeout(() => setRequested(id), grid ? 135 : 60)
    return () => clearTimeout(timer)
  }, [id, grid, requested])
  useEffect(() => {
    if (!shown || requested === shown) return
    const timer = setTimeout(() => setShown(''), 650)
    return () => clearTimeout(timer)
  }, [shown, requested])
  const layers = shown && shown !== requested ? [shown, requested] : [requested]
  return (
    <div className="bp-art">
      {layers.map((key) => (
        <GameArtwork
          key={key + poster}
          id={key}
          mode={poster ? 'poster' : 'scenery'}
          grid={grid}
          onReady={() => {
            if (key === requested) setShown(key)
          }}
        />
      ))}
    </div>
  )
}

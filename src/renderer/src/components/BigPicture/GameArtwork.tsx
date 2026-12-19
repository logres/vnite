import { GameImage } from '@ui/game-image'
import { useState } from 'react'

type Source = 'cover' | 'background' | 'wideCover'
const posters: Source[] = ['cover', 'background', 'wideCover']
const scenery: Source[] = ['background', 'wideCover', 'cover']
const thumbnails: Source[] = ['wideCover', 'background', 'cover']

export function GameArtwork({
  id,
  poster,
  onLoad
}: {
  id: string
  poster: boolean
  onLoad?: React.ReactEventHandler<HTMLImageElement>
}): React.JSX.Element {
  const [ready, setReady] = useState(false)
  const sources = poster ? posters : onLoad ? scenery : thumbnails
  const picture = sources.reduceRight<React.ReactNode>(
    (fallback, type) => (
      <GameImage
        key={type}
        gameId={id}
        type={type}
        fit={poster ? 'contain' : 'cover'}
        alt=""
        className="bp-image"
        onLoad={(event) => {
          setReady(true)
          onLoad?.(event)
        }}
        onError={() => setReady(false)}
        fallback={fallback}
      />
    ),
    null
  )

  return (
    <div className="bp-artwork" data-ready={ready}>
      {picture}
    </div>
  )
}

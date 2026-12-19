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
  const [image, setImage] = useState<{ url: string; ratio: number }>()
  const sources = poster ? posters : onLoad ? scenery : thumbnails
  const picture = sources.reduceRight<React.ReactNode>(
    (fallback, type) => (
      <GameImage
        key={type}
        gameId={id}
        type={type}
        fit="contain"
        alt=""
        className="bp-image"
        onLoad={(event) => {
          const img = event.currentTarget
          setImage({ url: img.currentSrc, ratio: img.naturalWidth / img.naturalHeight })
          onLoad?.(event)
        }}
        onError={() => setImage(undefined)}
        fallback={fallback}
      />
    ),
    null
  )

  // Keep the original visible when filling the screen would cut away over 24%.
  const target = onLoad ? innerWidth / innerHeight : 1.72
  const fit = poster || (image && Math.min(image.ratio / target, target / image.ratio) < 0.76)
  return (
    <div className="bp-artwork" data-fit={fit} data-ready={!!image}>
      {image && <img className="bp-wash" alt="" src={image.url} />}
      {picture}
    </div>
  )
}

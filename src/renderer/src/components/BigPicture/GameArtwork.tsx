import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useAttachmentStore } from '~/stores/useAttachmentStore'
import { createAttachmentUrl } from '~/utils'
import { sampleArtwork } from './artwork'
import { paintThumbnail, thumbnailWidth, thumbnailHeight } from './thumbnails'

type ArtworkProps = {
  id: string
  mode: 'tile' | 'poster' | 'scenery'
  grid?: boolean
  onReady?: () => void
}

type ImageSource = { attachmentId: string; timestamp: number; url: string }
const initialTimestamp = Date.now()

function useSource(id: string, mode: ArtworkProps['mode']): ImageSource | undefined {
  const cover = useAttachmentStore((s) => s.attachments.game?.[id]?.['images/cover.webp'])
  const background = useAttachmentStore((s) => s.attachments.game?.[id]?.['images/background.webp'])
  const wideCover = useAttachmentStore((s) => s.attachments.game?.[id]?.['images/wideCover.webp'])
  return useMemo(() => {
    const sources = { cover, background, wideCover }
    const order: (keyof typeof sources)[] =
      mode === 'scenery'
        ? ['background', 'wideCover', 'cover']
        : ['cover', 'background', 'wideCover']
    const type = order.find((type) => !sources[type]?.error)
    if (!type) return undefined
    const attachmentId = `images/${type}.webp`
    const timestamp = sources[type]?.timestamp ?? initialTimestamp
    return {
      attachmentId,
      timestamp,
      url: createAttachmentUrl('game', id, attachmentId, timestamp)
    }
  }, [id, mode, cover, background, wideCover])
}

function markMissing(id: string, source: ImageSource): void {
  const store = useAttachmentStore.getState()
  const info = store.attachments.game?.[id]?.[source.attachmentId]
  // An old request must not mark newly replaced artwork as missing.
  if ((info?.timestamp ?? initialTimestamp) === source.timestamp) {
    store.setAttachmentError('game', id, source.attachmentId, true)
  }
}

function FullArtwork({
  id,
  mode,
  grid = false,
  onReady,
  onSettled
}: ArtworkProps & { onSettled?: () => void }): React.JSX.Element {
  const source = useSource(id, mode)
  const image = useRef<HTMLImageElement>(null)
  const [decoded, setDecoded] = useState<string>()
  const ready = !!source && decoded === source.url

  useLayoutEffect(() => {
    setDecoded(undefined)
  }, [source?.url])

  useLayoutEffect(() => {
    const img = image.current
    if (!ready || !img || mode !== 'scenery') return
    let frame = 0
    const position = (): void => {
      const value = sampleArtwork(img, grid)
      if (value) img.style.setProperty('--bp-position', value)
    }
    const resize = (): void => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(position)
    }
    position()
    window.addEventListener('resize', resize)
    return () => {
      window.removeEventListener('resize', resize)
      cancelAnimationFrame(frame)
    }
  }, [grid, source?.url, ready, mode])

  useEffect(() => {
    if (ready) onReady?.()
    if (ready || !source) onSettled?.()
  }, [ready, source?.url])

  return (
    <div className="bp-artwork" data-ready={ready} data-mode={mode}>
      {source && (
        <img
          key={source.url}
          ref={image}
          src={source.url}
          alt=""
          decoding="async"
          draggable={false}
          className="bp-image"
          onLoad={async (event) => {
            const img = event.currentTarget
            try {
              await img.decode()
              if (image.current === img) setDecoded(source.url)
            } catch {
              if (image.current === img) markMissing(id, source)
            }
          }}
          onError={(event) => {
            if (image.current === event.currentTarget) markMissing(id, source)
          }}
        />
      )}
    </div>
  )
}

const TileArtwork = memo(function TileArtwork({ id, mode, onReady }: ArtworkProps) {
  const source = useSource(id, mode)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [painted, setPainted] = useState<string>()
  const [nativeImage, setNativeImage] = useState(false)

  useEffect(() => {
    if (!source || !canvas.current || nativeImage) return
    const controller = new AbortController()
    void paintThumbnail(source.url, canvas.current, controller.signal).then((result) => {
      if (controller.signal.aborted) return
      if (result === 'missing') markMissing(id, source)
      else if (result === 'unsupported') setNativeImage(true)
      else if (result === 'ready') {
        setPainted(source.url)
        onReady?.()
      }
    })
    return () => controller.abort()
  }, [id, source?.url, nativeImage])

  if (nativeImage) return <FullArtwork id={id} mode={mode} onReady={onReady} />
  return (
    <div className="bp-artwork" data-ready={!!source && painted === source.url} data-mode="tile">
      <canvas ref={canvas} width={thumbnailWidth} height={thumbnailHeight} className="bp-image" />
    </div>
  )
})

export function GameArtwork(props: ArtworkProps): React.JSX.Element {
  return props.mode === 'tile' ? <TileArtwork {...props} /> : <FullArtwork {...props} />
}

type Frame = { id: string; poster: boolean; key: string }
type BackdropFrames = { current?: Frame; outgoing?: Frame; pending?: Frame }

function createFrame(id: string, poster: boolean): Frame {
  return { id, poster, key: `${poster ? 'poster' : 'scenery'}:${id}` }
}

const fadeDuration = 300
const loadDeadline = 2400

export function Backdrop({
  id,
  poster,
  grid
}: {
  id: string
  poster: boolean
  grid: boolean
}): React.JSX.Element {
  const selection = createFrame(id, poster)
  const latestKey = useRef(selection.key)
  const [frames, setFrames] = useState<BackdropFrames>(() => ({ pending: selection }))
  const { current, outgoing, pending } = frames

  useLayoutEffect(() => {
    latestKey.current = selection.key
    setFrames((previous) =>
      previous.pending && previous.pending.key !== selection.key
        ? { ...previous, pending: undefined }
        : previous
    )
  }, [selection.key])

  useEffect(() => {
    if (outgoing || current?.key === selection.key || pending?.key === selection.key) return
    // Keyboard repeat and controller repeat can move faster than a UHD decode.
    // Only start decoding once the selection has paused.
    const timer = setTimeout(() => {
      if (latestKey.current === selection.key) {
        setFrames((previous) => ({ ...previous, pending: selection }))
      }
    }, 135)
    return () => clearTimeout(timer)
  }, [selection.key, current, outgoing, pending])

  function show(frame: Frame): void {
    if (latestKey.current !== frame.key) return
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    setFrames((previous) => {
      if (previous.pending !== frame || latestKey.current !== frame.key) return previous
      return { current: frame, outgoing: reduceMotion ? undefined : previous.current }
    })
  }

  useEffect(() => {
    if (!pending || pending.key !== selection.key) return
    const timer = setTimeout(() => show(pending), loadDeadline)
    return () => clearTimeout(timer)
  }, [pending, selection.key])

  function finishFade(frame: Frame): void {
    setFrames((previous) =>
      previous.outgoing === frame ? { ...previous, outgoing: undefined } : previous
    )
  }

  useEffect(() => {
    if (!outgoing) return
    const timer = setTimeout(() => finishFade(outgoing), fadeDuration + 80)
    return () => clearTimeout(timer)
  }, [outgoing])

  // Retain one visible frame and either an outgoing crossfade or a pending
  // decode. A pending frame is removed immediately when its selection changes.
  const incoming = pending?.key === selection.key && pending.key !== current?.key ? pending : null
  return (
    <div
      className="bp-art"
      style={{ '--bp-fade-duration': `${fadeDuration}ms` } as React.CSSProperties}
    >
      {[outgoing, current, incoming].map((frame) =>
        frame ? (
          <div
            key={frame.key}
            className="bp-art-layer"
            data-state={
              frame === incoming
                ? 'pending'
                : frame === current && outgoing
                  ? 'entering'
                  : 'visible'
            }
            onAnimationEnd={(event) => {
              if (event.target === event.currentTarget && frame === current && outgoing)
                finishFade(outgoing)
            }}
          >
            <FullArtwork
              id={frame.id}
              mode={frame.poster ? 'poster' : 'scenery'}
              grid={grid}
              onSettled={() => show(frame)}
            />
          </div>
        ) : null
      )}
    </div>
  )
}

import type { ArtworkFrame } from '@appTypes/artworkFrame'
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { artworkSession, useAttachmentStore } from '~/stores/useAttachmentStore'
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
    const timestamp = sources[type]?.timestamp ?? artworkSession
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
  if ((info?.timestamp ?? artworkSession) === source.timestamp) {
    store.setAttachmentError('game', id, source.attachmentId, true)
  }
}

// Keep adjacent previews in Chromium's decoded image cache. Preload only
// visible, non-private candidates supplied by the current shelf.
export function WarmArtwork({ id, poster }: { id: string; poster: boolean }): null {
  const source = useSource(id, poster ? 'poster' : 'scenery')
  useEffect(() => {
    if (!source) return
    const img = new Image()
    img.decoding = 'async'
    img.fetchPriority = 'low'
    const timer = window.setTimeout(() => {
      img.src = source.url + '&bp=preview'
      void img.decode().catch(() => {})
    }, 65)
    return () => {
      window.clearTimeout(timer)
      img.removeAttribute('src')
    }
  }, [source?.url])
  return null
}

function FullArtwork({
  id,
  mode,
  grid = false,
  framing,
  onReady,
  onSettled,
  selected = true,
  active = true
}: ArtworkProps & {
  onSettled?: () => void
  selected?: boolean
  active?: boolean
  framing?: ArtworkFrame
}): React.JSX.Element {
  const source = useSource(id, mode)
  const image = useRef<HTMLImageElement>(null)
  const [decoded, setDecoded] = useState<string>()
  const [full, setFull] = useState<string>()
  const [detail, setDetail] = useState<string>()
  const [failedVariant, setFailedVariant] = useState<string>()
  const tile = mode === 'tile'
  const inset =
    mode === 'scenery' && source?.attachmentId === 'images/background.webp'
      ? framing?.inset
      : undefined
  const original = !!source && failedVariant === source.url
  const url = source && (original ? source.url : source.url + (tile ? '&bp=tile' : '&bp=preview'))
  const ready = !!url && decoded === url

  function retry(img: HTMLImageElement): void {
    if (!source || image.current !== img) return
    // A broken cached preview does not make the attachment itself unavailable.
    if (original) markMissing(id, source)
    else setFailedVariant(source.url)
  }

  useLayoutEffect(() => {
    const img = image.current
    if (!ready || !img || mode !== 'scenery') return
    // Only the displayed background may tint the controls. Cold preloads,
    // cancelled selections and outgoing frames never own the accent.
    const host = active ? img.closest<HTMLElement>('.bp') : null
    let frame = 0
    const position = (): void => {
      const value = sampleArtwork(
        img,
        grid,
        source?.attachmentId === 'images/background.webp' ? framing : undefined
      )
      if (value) img.parentElement?.style.setProperty('--bp-position', value.position)
      if (value?.hue !== undefined) host?.style.setProperty('--bp-hue', String(value.hue))
    }
    const resize = (): void => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(position)
    }
    position()
    window.addEventListener('resize', resize)
    return () => {
      host?.style.removeProperty('--bp-hue')
      window.removeEventListener('resize', resize)
      cancelAnimationFrame(frame)
    }
  }, [grid, url, ready, mode, active, framing])

  useEffect(() => {
    if (ready) onReady?.()
    if (ready || !source) onSettled?.()
  }, [ready, url])
  useEffect(() => {
    if (!source || !ready || !active || !selected || tile || original) return
    // A visible frame may only be waiting for its successor. Retain its
    // colour and any loaded detail, but never start a new UHD decode for it.
    const upgrade = window.setTimeout(() => setFull(source.url), 120)
    return () => window.clearTimeout(upgrade)
  }, [ready, source?.url, active, selected, tile, original])
  return (
    <div
      className="bp-artwork"
      style={
        inset
          ? ({ '--bp-view': 'inset(' + inset.join('% ') + '%)' } as React.CSSProperties)
          : undefined
      }
      data-ready={ready}
      data-mode={mode}
      data-scenery={mode === 'scenery' && source?.attachmentId !== 'images/cover.webp'}
    >
      {url && (
        <img
          key={url}
          ref={image}
          src={url}
          alt=""
          decoding="async"
          draggable={false}
          className="bp-image"
          onLoad={async (event) => {
            const img = event.currentTarget
            try {
              await img.decode()
              if (image.current === img) setDecoded(url)
            } catch {
              retry(img)
            }
          }}
          onError={(e) => retry(e.currentTarget)}
        />
      )}
      {source && !original && full === source.url && (
        <img
          key={'full' + full}
          className="bp-image bp-detail"
          alt=""
          draggable={false}
          decoding="async"
          src={full}
          data-loaded={detail === full}
          onLoad={async (e) => {
            const img = e.currentTarget
            try {
              await img.decode()
              if (img.isConnected) setDetail(full)
            } catch {
              /* Leave the preview visible. */
            }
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

const loadDeadline = 2400

export function Backdrop({
  id,
  poster,
  grid,
  frameFor,
  allowPrevious,
  slow = false,
  active
}: {
  id: string
  poster: boolean
  grid: boolean
  frameFor: (id: string) => ArtworkFrame | undefined
  allowPrevious: (id: string) => boolean
  slow?: boolean
  active: boolean
}): React.JSX.Element {
  const fadeDuration = slow ? 1050 : 155
  const selection = createFrame(id, poster)
  const latestKey = useRef(selection.key)
  const [frames, setFrames] = useState<BackdropFrames>(() => ({ pending: selection }))
  const { pending } = frames
  // A change of shelf or privacy settings can make the outgoing picture
  // ineligible. Drop it synchronously, even while the next picture decodes.
  const permitted = (frame?: Frame): Frame | undefined =>
    frame && (frame.id === id || allowPrevious(frame.id)) ? frame : undefined
  const current = permitted(frames.current)
  const outgoing = permitted(frames.outgoing)

  useLayoutEffect(() => {
    latestKey.current = selection.key
    setFrames((previous) => {
      if (previous.current?.key === selection.key)
        return previous.pending ? { current: previous.current } : previous
      if (previous.pending?.key === selection.key) return previous
      return { current: previous.current, pending: selection }
    })
  }, [selection.key])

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
    const previous = frames.outgoing
    if (!previous) return
    const timer = setTimeout(() => finishFade(previous), fadeDuration + 80)
    return () => clearTimeout(timer)
  }, [frames.outgoing, fadeDuration])

  // Retain one visible frame and either an outgoing crossfade or a pending
  // decode. A pending frame is removed immediately when its selection changes.
  const incoming = pending?.key === selection.key && pending.key !== current?.key ? pending : null
  return (
    <div
      className="bp-art"
      data-current={current?.key === selection.key}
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
              framing={frameFor(frame.id)}
              selected={frame.key === selection.key}
              active={active && frame === current}
              onSettled={() => show(frame)}
            />
          </div>
        ) : null
      )}
    </div>
  )
}

import type { ArtworkFrame } from '@appTypes/artworkFrame'
import { artworkPosition, artworkSample, measureArtwork, type ArtworkDetail } from '@appUtils'

const detailCache = new WeakMap<HTMLImageElement, ArtworkDetail | null>()

function measureDetail(img: HTMLImageElement): ArtworkDetail | null {
  const canvas = document.createElement('canvas')
  const width = (canvas.width = artworkSample.width)
  const height = (canvas.height = artworkSample.height)
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx || !img.naturalWidth || !img.naturalHeight) return null
  let pixels: Uint8ClampedArray
  try {
    ctx.imageSmoothingEnabled = false
    ctx.drawImage(img, 0, 0, width, height)
    pixels = ctx.getImageData(0, 0, width, height).data
  } catch {
    return null // Some attachment providers disallow canvas readback.
  }
  return measureArtwork(pixels, width, height)
}

export function sampleArtwork(
  img: HTMLImageElement,
  grid: boolean,
  frame?: ArtworkFrame
): { position: string; hue?: number } | null {
  // A background keeps the same decoded element until its crossfade ends.
  // Resize and grid-mode changes only need to recalculate the crop geometry.
  if (!img.naturalWidth || !img.naturalHeight) return null
  if (!detailCache.has(img)) detailCache.set(img, measureDetail(img))
  const detail = detailCache.get(img)
  if (!detail) return null
  // During desktop preloading the image has no box. Once visible, use its
  // actual viewport even when a stream or a window is smaller than the display.
  const viewport =
    img.clientWidth && img.clientHeight
      ? img.clientWidth / img.clientHeight
      : screen.width / screen.height
  const { x, y } = artworkPosition(
    detail,
    img.naturalWidth / img.naturalHeight,
    viewport,
    frame,
    grid
  )
  return { position: x + '% ' + y + '%', hue: detail.hue }
}

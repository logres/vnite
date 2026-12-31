import type { ArtworkFrame } from '@appTypes/artworkFrame'
import { artworkBounds, artworkPosition, measureArtwork } from '@appUtils'
import sharp from 'sharp'
import { renderVariant } from '../system/services/artworkCache'

// Render all four strips from the exact same preview used by the shelf,
// without opening a window or writing a file.
const viewports = [
  [2560, 1600],
  [3840, 2160],
  [2360, 1640],
  [2622, 1206]
] as const
const stripWidth = 480
const gap = 6
type Panel = {
  viewport: (typeof viewports)[number]
  top: number
  height: number
  x: number
  y: number
}

export async function previewFrames(
  bytes: Buffer | null,
  next: ArtworkFrame
): Promise<{
  mime: string
  width: number
  height: number
  panels: Panel[]
  base64: string
}> {
  if (!bytes) throw Error('Background missing')
  const { data, info } = await sharp(await renderVariant(bytes, 'preview'))
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
  const { width, height, channels } = info
  const source = sharp(data, { raw: { width, height, channels } })
  const detail = measureArtwork(data, width, height)
  const bounds = artworkBounds(next)
  const innerWidth = width * bounds.width
  const innerHeight = height * bounds.height
  const panels: Panel[] = []
  const layers: sharp.OverlayOptions[] = []
  let top = 0
  for (const viewport of viewports) {
    const ratio = viewport[0] / viewport[1]
    const { x, y } = artworkPosition(detail, width / height, ratio, next)
    const w = Math.max(1, Math.round(Math.min(innerWidth, innerHeight * ratio)))
    const h = Math.max(1, Math.round(Math.min(innerHeight, innerWidth / ratio)))
    const stripHeight = Math.round(stripWidth / ratio)
    const input = await source
      .clone()
      .extract({
        left: Math.min(width - w, Math.round(width * bounds.left + ((innerWidth - w) * x) / 100)),
        top: Math.min(height - h, Math.round(height * bounds.top + ((innerHeight - h) * y) / 100)),
        width: w,
        height: h
      })
      .resize(stripWidth, stripHeight, { fit: 'fill' })
      .raw()
      .toBuffer()
    layers.push({ input, raw: { width: stripWidth, height: stripHeight, channels }, left: 0, top })
    panels.push({ viewport, top, height: stripHeight, x, y })
    top += stripHeight + gap
  }
  const size = { width: stripWidth, height: top - gap }
  const output = await sharp({ create: { ...size, channels: 3, background: '#101925' } })
    .composite(layers)
    .webp({ quality: 85 })
    .toBuffer()
  return { mime: 'image/webp', ...size, panels, base64: output.toString('base64') }
}

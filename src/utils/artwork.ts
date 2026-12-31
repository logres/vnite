import type { ArtworkFrame } from '@appTypes/artworkFrame'

// Store the point on the original illustration, not the screen-specific
// offset. Object-position measures the percentage of the *cropped* distance.
export function focusedPosition(point: number, fraction: number, target: number): number {
  if (fraction >= 1) return 50
  return Math.min(100, Math.max(0, Math.round((point - 100 * fraction * target) / (1 - fraction))))
}

// Slide the viewport over a low-resolution edge map. Favour detail on the
// open side of the display, with a centre bias when the scene is uniform.
export function cropPosition(detail: number[], fraction: number, target: number): number {
  const span = Math.max(1, Math.round(detail.length * fraction))
  const travel = detail.length - span
  if (travel <= 1) return 50
  let best = -Infinity
  let position = 0
  for (let offset = 0; offset <= travel; offset++) {
    const bias = (offset / travel - 0.5) ** 2
    let score = 0
    for (let i = 0; i < span; i++) {
      const x = (i + 0.5) / span
      const edge = Math.min(1, x * 7, (1 - x) * 7)
      const weight = 1 - 0.7 * Math.abs(x - target)
      score += detail[i + offset] * edge * weight
    }
    score = score * (1 - 0.28 * bias) - bias
    if (score > best) {
      best = score
      position = offset
    }
  }
  return Math.round((100 * position) / travel)
}

// A small hue histogram keeps neutral highlights and shadows out of the
// selection accent. It uses the same 48 × 30 sample as the crop calculation.
export function artworkHue(pixels: ArrayLike<number>): number | undefined {
  const bins = new Float32Array(18)
  for (let i = 0; i < pixels.length; i += 4) {
    const r = pixels[i],
      g = pixels[i + 1],
      b = pixels[i + 2]
    const high = Math.max(r, g, b)
    const chroma = high - Math.min(r, g, b)
    if (chroma < 36 || high < 65) continue
    const sector =
      high === r ? (g - b) / chroma : high === g ? 2 + (b - r) / chroma : 4 + (r - g) / chroma
    const index = (Math.round(sector * 3) + bins.length) % bins.length
    bins[index] += (chroma / 255) ** 2 * (pixels[i + 3] / 255)
  }
  const strength = Math.max(...bins)
  if (strength < (pixels.length / 4) * 0.004) return
  return bins.indexOf(strength) * 20
}

export type ArtworkDetail = { columns: number[]; rows: number[]; hue?: number }

const width = 48
const height = 30
const scale = 4
export const artworkSample = { width: width * scale, height: height * scale }

// Canvas smoothing and libvips use different filters. The same picture can
// otherwise pick a completely different subject on a narrow screen. Take
// sixteen nearest samples per cell, matching Chromium at exact boundaries.
export function measureArtwork(
  rgba: ArrayLike<number>,
  imageWidth: number,
  imageHeight: number
): ArtworkDetail {
  const sums = new Uint16Array(width * height * 4)
  const xs = Uint32Array.from(
    { length: artworkSample.width },
    (_, i) => Math.ceil(((i + 0.5) * imageWidth) / artworkSample.width) - 1
  )
  for (let y = 0; y < artworkSample.height; y++) {
    const from = (Math.ceil(((y + 0.5) * imageHeight) / artworkSample.height) - 1) * imageWidth
    const to = Math.floor(y / scale) * width
    for (let x = 0; x < xs.length; x++) {
      const src = (from + xs[x]) * 4
      const dst = (to + Math.floor(x / scale)) * 4
      for (let c = 0; c < 4; c++) sums[dst + c] += rgba[src + c]
    }
  }
  const pixels = Uint8ClampedArray.from(sums, (value) => Math.round(value / (scale * scale)))
  const columns = Array<number>(width).fill(0)
  const rows = Array<number>(height).fill(0)
  const luminance = new Float32Array(width * height)
  for (let i = 0; i < luminance.length; i++) {
    const x = i % width,
      y = Math.floor(i / width)
    const r = pixels[4 * i],
      g = pixels[4 * i + 1],
      b = pixels[4 * i + 2]
    const light = (luminance[i] = 0.2126 * r + 0.7152 * g + 0.0722 * b)
    if (x === 0 || y === 0) continue
    const texture = Math.abs(light - luminance[i - 1]) + Math.abs(light - luminance[i - width])
    if (x > 1 && x < width - 2 && y > 1 && y < height - 2) {
      columns[x] += texture
      rows[y] += texture * (1 - y / height)
    }
  }
  return { columns, rows, hue: artworkHue(pixels) }
}

export function artworkBounds(frame?: ArtworkFrame): {
  left: number
  top: number
  width: number
  height: number
} {
  const [top, right, bottom, left] = frame?.inset ?? [0, 0, 0, 0]
  return {
    left: left / 100,
    top: top / 100,
    width: (100 - left - right) / 100,
    height: (100 - top - bottom) / 100
  }
}

// Both the renderer and the CLI use CSS object-position percentages. The
// source focus stays put when a printed edge is excluded from the view.
export function artworkPosition(
  detail: ArtworkDetail,
  sourceAspect: number,
  viewport: number,
  frame?: ArtworkFrame,
  grid = false
): { x: number; y: number } {
  const { left, top, width, height } = artworkBounds(frame)
  const aspect = (sourceAspect * width) / height / viewport
  function range(values: number[], start: number, length: number): number[] {
    if (length === 1) return values
    return values.slice(
      Math.floor(start * values.length),
      Math.ceil((start + length) * values.length)
    )
  }
  const x =
    frame?.x === undefined
      ? cropPosition(range(detail.columns, left, width), 1 / aspect, grid ? 0.28 : 0.55)
      : focusedPosition((frame.x - 100 * left) / width, 1 / aspect, grid ? 0.28 : 0.5)
  const y =
    frame?.y === undefined
      ? cropPosition(range(detail.rows, top, height), aspect, 0.4)
      : focusedPosition((frame.y - 100 * top) / height, aspect, 0.4)
  return { x, y }
}

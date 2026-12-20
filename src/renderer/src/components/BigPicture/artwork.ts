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

type Detail = { columns: number[]; rows: number[] }
const detailCache = new WeakMap<HTMLImageElement, Detail | null>()

function measureDetail(img: HTMLImageElement): Detail | null {
  const canvas = document.createElement('canvas')
  const width = (canvas.width = 48)
  const height = (canvas.height = 30)
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx || !img.naturalWidth || !img.naturalHeight) return null
  const columns = Array<number>(width).fill(0)
  const rows = Array<number>(height).fill(0)
  let pixels: Uint8ClampedArray
  try {
    ctx.drawImage(img, 0, 0, width, height)
    pixels = ctx.getImageData(0, 0, width, height).data
  } catch {
    return null // Some attachment providers disallow canvas readback.
  }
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
  return { columns, rows }
}

export function sampleArtwork(img: HTMLImageElement, grid: boolean): string | null {
  // A background keeps the same decoded element until its crossfade ends.
  // Resize and grid-mode changes only need to recalculate the crop geometry.
  if (!img.naturalWidth || !img.naturalHeight) return null
  if (!detailCache.has(img)) detailCache.set(img, measureDetail(img))
  const detail = detailCache.get(img)
  if (!detail) return null
  // Desktop preloading and native fullscreen must use the same crop.
  const aspect = img.naturalWidth / img.naturalHeight / (screen.width / screen.height)
  const x = cropPosition(detail.columns, 1 / aspect, grid ? 0.28 : 0.55)
  const y = cropPosition(detail.rows, aspect, 0.4)
  return x + '% ' + y + '%'
}

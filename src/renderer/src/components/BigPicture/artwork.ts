// Probe the visible crop only. Use the first quiet corner as a stable home for
// the controls, so stepping through a row never makes the row jump sides.
export const corners = ['left', 'right', 'bottom-left', 'bottom-right'] as const
export type Corner = (typeof corners)[number]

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

export function sampleArtwork(
  img: HTMLImageElement,
  dock?: Corner
): { corner: Corner; accent: string; position: string } | null {
  const canvas = document.createElement('canvas')
  const width = (canvas.width = 48)
  const height = (canvas.height = 30)
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx || !img.naturalWidth || !img.naturalHeight) return null
  ctx.drawImage(img, 0, 0, width, height)
  const columns = Array<number>(width).fill(0)
  const rows = Array<number>(height).fill(0)
  let pixels: Uint8ClampedArray
  try {
    pixels = ctx.getImageData(0, 0, width, height).data
  } catch {
    return null // Some attachment providers disallow canvas readback.
  }
  const luminance = new Float32Array(width * height)
  const costs = [0, 0, 0, 0]
  const color = [0, 0, 0]
  let weight = 0
  for (let i = 0; i < luminance.length; i++) {
    const x = i % width,
      y = Math.floor(i / width)
    const r = pixels[4 * i],
      g = pixels[4 * i + 1],
      b = pixels[4 * i + 2]
    const light = (luminance[i] = 0.2126 * r + 0.7152 * g + 0.0722 * b)
    const saturation = Math.max(r, g, b) - Math.min(r, g, b)
    color[0] += r * saturation
    color[1] += g * saturation
    color[2] += b * saturation
    weight += saturation
    if (x === 0 || y === 0) continue
    const texture = Math.abs(light - luminance[i - 1]) + Math.abs(light - luminance[i - width])
    if (x > 1 && x < width - 2 && y > 1 && y < height - 2) {
      columns[x] += texture
      rows[y] += texture * (1 - y / height)
    }
    const cost = texture + light * 0.11
    const side = Number(x >= width / 2)
    costs[side] += cost * (y >= 9 ? 1 : 0.42)
    if (y >= 16) costs[2 + side] += cost * 1.77
  }
  const corner = corners[costs.indexOf(Math.min(...costs))]
  const accent =
    weight > 0
      ? 'rgb(' + color.map((v) => Math.round(84 + (v / weight) * 0.67)).join(' ') + ')'
      : '#80d9ed'
  const aspect = img.naturalWidth / img.naturalHeight / (innerWidth / innerHeight)
  const side = (dock ?? corner).endsWith('right') ? 0.32 : 0.68
  const x = cropPosition(columns, 1 / aspect, side)
  const y = cropPosition(rows, aspect, 0.4)
  return { corner, accent, position: x + '% ' + y + '%' }
}

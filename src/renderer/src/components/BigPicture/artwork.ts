// Probe the visible crop only. Use the first quiet corner as a stable home for
// the controls, so stepping through a row never makes the row jump sides.
export const corners = ['left', 'right', 'bottom-left', 'bottom-right'] as const
export type Corner = (typeof corners)[number]

export function sampleArtwork(img: HTMLImageElement): { corner: Corner; accent: string } | null {
  const canvas = document.createElement('canvas')
  const width = (canvas.width = 48)
  const height = (canvas.height = 30)
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx || !img.naturalWidth || !img.naturalHeight) return null
  const scale = Math.max(innerWidth / img.naturalWidth, innerHeight / img.naturalHeight)
  const w = innerWidth / scale
  const h = innerHeight / scale
  ctx.drawImage(
    img,
    (img.naturalWidth - w) / 2,
    (img.naturalHeight - h) / 2,
    w,
    h,
    0,
    0,
    width,
    height
  )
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
  return { corner, accent }
}

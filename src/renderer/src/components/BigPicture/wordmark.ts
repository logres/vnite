type Sample = Pick<ImageData, 'width' | 'height' | 'data'>

type Wordmark = {
  left: number
  top: number
  width: number
  height: number
  dark: boolean
}

// The file is often a full 16:9 canvas, even when the title runs vertically.
// Ignore compression noise but leave a sample of breathing room for antialiasing.
export function measureWordmark({ width, height, data }: Sample): Wordmark | undefined {
  let left = width,
    top = height,
    right = -1,
    bottom = -1
  let pixels = 0
  let ink = 0
  let light = 0
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (x + y * width) * 4
      const alpha = data[i + 3]
      if (alpha < 32) continue
      light += alpha * (0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2])
      ink += alpha
      pixels++
      left = Math.min(left, x)
      right = Math.max(right, x)
      top = Math.min(top, y)
      bottom = Math.max(bottom, y)
    }
  }
  const area = (right - left + 1) * (bottom - top + 1)
  // Never put an opaque rectangular picture on top of the illustration.
  if (pixels < 16 || pixels > area * 0.94) return
  left = Math.max(0, left - 1)
  top = Math.max(0, top - 1)
  return {
    left,
    top,
    width: Math.min(width, right + 2) - left,
    height: Math.min(height, bottom + 2) - top,
    dark: light / ink < 116
  }
}

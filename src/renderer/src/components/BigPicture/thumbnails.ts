export const thumbnailWidth = 384
export const thumbnailHeight = 552
const maxCached = 36
const maxDecodes = 3

type Result = 'ready' | 'missing' | 'unsupported' | 'cancelled'
const cache = new Map<string, ImageBitmap>()
let idleTimer: ReturnType<typeof setTimeout>
const queue: (() => Promise<void>)[] = []
let decoding = 0

function keepBitmap(url: string, bitmap: ImageBitmap): void {
  cache.get(url)?.close()
  cache.delete(url)
  cache.set(url, bitmap)
  if (cache.size > maxCached) {
    const oldest = cache.keys().next().value!
    cache.get(oldest)?.close()
    cache.delete(oldest)
  }
}

function refreshCacheTimer(): void {
  clearTimeout(idleTimer)
  idleTimer = setTimeout(() => {
    cache.forEach((bitmap) => bitmap.close())
    cache.clear()
  }, 30000)
}

async function makeThumbnail(url: string, signal: AbortSignal): Promise<ImageBitmap | Result> {
  const image = new Image()
  // createImageBitmap performs the decode. Waiting for image.decode() first
  // puts small covers behind unrelated UHD backgrounds in Chromium's queue.
  // An abandoned grid must also release its slots without waiting for a load.
  const loaded = await new Promise<boolean>((resolve) => {
    const finish = (ok: boolean): void => {
      signal.removeEventListener('abort', cancel)
      resolve(ok)
    }
    const cancel = (): void => {
      image.removeAttribute('src')
      finish(false)
    }
    signal.addEventListener('abort', cancel, { once: true })
    image.addEventListener('load', () => finish(true), { once: true })
    image.addEventListener('error', () => finish(false), { once: true })
    image.decoding = 'async'
    image.src = url
  })
  if (signal.aborted) return 'cancelled'
  if (!loaded) return 'missing'
  try {
    const { naturalWidth: width, naturalHeight: height } = image
    const aspect = thumbnailWidth / thumbnailHeight
    const cropWidth = Math.min(width, Math.round(height * aspect))
    const cropHeight = Math.min(height, Math.round(width / aspect))
    if (!cropWidth || !cropHeight) return 'missing'
    try {
      return await createImageBitmap(
        image,
        Math.round((width - cropWidth) * 0.5),
        Math.round((height - cropHeight) * 0.28),
        cropWidth,
        cropHeight,
        { resizeWidth: thumbnailWidth, resizeHeight: thumbnailHeight, resizeQuality: 'high' }
      )
    } catch {
      // Native image rendering still works if this attachment cannot be copied.
      return 'unsupported'
    }
  } finally {
    image.removeAttribute('src')
  }
}

async function paint(url: string, canvas: HTMLCanvasElement, signal: AbortSignal): Promise<Result> {
  if (signal.aborted) return 'cancelled'
  const context = canvas.getContext('2d')
  if (!context) return 'unsupported'
  let bitmap = cache.get(url)
  if (bitmap) {
    cache.delete(url)
    cache.set(url, bitmap)
  } else {
    const tile = await makeThumbnail(url + '&bp=tile', signal)
    const result = tile === 'missing' && !signal.aborted ? await makeThumbnail(url, signal) : tile
    if (typeof result === 'string') return result
    if (signal.aborted) {
      result.close()
      return 'cancelled'
    }
    bitmap = result
    keepBitmap(url, bitmap)
  }
  refreshCacheTimer()
  try {
    context.clearRect(0, 0, thumbnailWidth, thumbnailHeight)
    context.drawImage(bitmap, 0, 0)
  } catch {
    return 'unsupported'
  }
  return 'ready'
}

function drainQueue(): void {
  while (decoding < maxDecodes && queue.length) {
    const job = queue.shift()!
    decoding++
    void job().finally(() => {
      decoding--
      drainQueue()
    })
  }
}

// Limit transient UHD decodes when a 25-tile page is mounted. Only the cropped
// 384x552 results survive in the bounded cache, never the source images.
export function paintThumbnail(
  url: string,
  canvas: HTMLCanvasElement,
  signal: AbortSignal
): Promise<Result> {
  if (signal.aborted) return Promise.resolve('cancelled')
  if (cache.has(url)) return paint(url, canvas, signal)
  return new Promise((resolve) => {
    const cancel = (): void => {
      const index = queue.indexOf(start)
      if (index === -1) return
      queue.splice(index, 1)
      resolve('cancelled')
    }
    const start = async (): Promise<void> => {
      signal.removeEventListener('abort', cancel)
      try {
        resolve(await paint(url, canvas, signal))
      } catch {
        resolve('unsupported')
      }
    }
    signal.addEventListener('abort', cancel, { once: true })
    queue.push(start)
    drainQueue()
  })
}

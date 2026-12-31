import fs from 'fs'
import path from 'path'
import { createHash } from 'crypto'
import sharp from 'sharp'
import { Semaphore } from 'async-mutex'

type Variant = 'tile' | 'preview'
const queue = new Semaphore(2)
const active = new Map<string, Promise<Buffer>>()
let writes = 0

// Share the exact preview raster with the CLI without writing a cache entry
// when a caller only wants to inspect the framing.
export async function renderVariant(input: Buffer, variant: Variant): Promise<Buffer> {
  return sharp(input, { limitInputPixels: 32_000_000 })
    .resize({
      width: variant === 'tile' ? 480 : 1440,
      height: variant === 'tile' ? 600 : 1000,
      fit: 'inside',
      withoutEnlargement: true
    })
    .jpeg({ quality: variant === 'tile' ? 87 : 90 })
    .toBuffer()
}

// Immutable keys come from PouchDB, never from a renderer-provided path or timestamp.
export async function artworkVariant(
  root: string,
  digest: string,
  variant: Variant,
  read: () => Promise<Buffer>
): Promise<Buffer> {
  const key = createHash('sha256').update(digest).digest('hex')
  const folder = path.join(root, 'ArtworkCache', 'big-picture-v1')
  const file = path.join(folder, key + '-' + variant + '.jpg')
  const existing = active.get(file)
  if (existing) return existing
  const job = (async () => {
    const cached = await fs.promises.readFile(file).catch(() => null)
    if (cached?.length && cached[0] === 255 && cached[1] === 216 && cached.at(-1) === 217)
      return cached
    return queue.runExclusive(async () => {
      const output = await renderVariant(await read(), variant)
      try {
        await fs.promises.mkdir(folder, { recursive: true })
        await fs.promises.writeFile(file, new Uint8Array(output))
        if (++writes % 64 === 1) void trimCache(folder).catch(() => {})
      } catch {
        /* An unwritable cache must not block the gallery. */
      }
      return output
    })
  })()
  active.set(file, job)
  try {
    return await job
  } finally {
    active.delete(file)
  }
}

async function trimCache(folder: string): Promise<void> {
  const names = (await fs.promises.readdir(folder)).filter((name) =>
    /^[0-9a-f]{64}-(tile|preview)\.jpg$/.test(name)
  )
  if (names.length < 512) return
  const files = await Promise.all(
    names.map(async (name) => {
      const file = path.join(folder, name)
      return { file, mtime: (await fs.promises.stat(file)).mtimeMs }
    })
  )
  for (const { file } of files.sort((a, b) => a.mtime - b.mtime).slice(0, -448)) {
    if (!active.has(file)) await fs.promises.unlink(file).catch(() => {})
  }
}

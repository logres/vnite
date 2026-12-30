import { open } from 'node:fs/promises'
import { fileTypeFromBuffer } from 'file-type'
import sharp from 'sharp'
import type { gameDoc } from '@appTypes/models'
import type { ArtworkKind } from '../scraper/services/hdArtwork'
import type { Request } from './commands'
import type { Reply } from './transport'

const kinds: readonly ArtworkKind[] = ['cover', 'background', 'logo']
const targets = {
  cover: { height: 2400 },
  background: { width: 3840, height: 2160 },
  logo: { longEdge: 600 }
}

type Snapshot = gameDoc & {
  _rev?: string
  _attachments?: Record<string, { length?: number }>
}

interface Store {
  read: (id: string, kind: ArtworkKind) => Promise<Buffer | null>
  write: (id: string, kind: ArtworkKind, image: Buffer, revision: string) => Promise<boolean>
}

interface Dimensions {
  width: number
  height: number
  bytes: number
  hasAlpha: boolean
  belowTarget: boolean
}

type Info = { status: 'missing' | 'unreadable' } | ({ status: 'present' } & Dimensions)

function dimensions(
  kind: ArtworkKind,
  width: number,
  height: number,
  bytes: number,
  hasAlpha: boolean
): Dimensions {
  const belowTarget =
    kind === 'logo'
      ? Math.max(width, height) < targets.logo.longEdge
      : kind === 'cover'
        ? height < targets.cover.height
        : width < targets.background.width || height < targets.background.height
  return { width, height, bytes, hasAlpha, belowTarget }
}

function hasImage(game: Snapshot, kind: ArtworkKind): boolean {
  return !!game._attachments?.['images/' + kind + '.webp']
}

async function inspect(
  game: Snapshot,
  kind: ArtworkKind,
  store: Store,
  candidate?: Buffer
): Promise<{ info: Info; same?: boolean }> {
  if (!hasImage(game, kind)) return { info: { status: 'missing' } }
  try {
    const buffer = await store.read(game._id, kind)
    if (!buffer) return { info: { status: 'unreadable' } }
    const { width, height, hasAlpha } = await sharp(buffer).metadata()
    return {
      info: { status: 'present', ...dimensions(kind, width, height, buffer.length, hasAlpha) },
      same: candidate?.equals(buffer)
    }
  } catch {
    return { info: { status: 'unreadable' } }
  }
}

async function localImage(
  file: string,
  kind: ArtworkKind
): Promise<{ bytes: Buffer; info: Dimensions }> {
  const handle = await open(file, 'r')
  let raw: Uint8Array<ArrayBuffer>
  try {
    const stat = await handle.stat()
    if (!stat.isFile() || stat.size < 1 || stat.size > 32 * 1024 * 1024)
      throw Error('Invalid file size')
    raw = new Uint8Array(stat.size)
    if ((await handle.read(raw)).bytesRead !== stat.size) throw Error('Incomplete input')
  } finally {
    await handle.close()
  }
  const format = await fileTypeFromBuffer(raw)
  if (!format || !['jpg', 'png', 'webp'].includes(format.ext)) throw Error('Unsupported format')
  const input = Buffer.from(raw.buffer)
  const source = sharp(input, { limitInputPixels: 25_000_000, failOn: 'warning' })
  const meta = await source.metadata()
  if ((meta.pages ?? 1) > 1) throw Error('Animated image')
  // Even a file with a valid WebP header must decode before a byte-for-byte import.
  const sample = await source
    .clone()
    .resize(96, 96, { fit: 'inside' })
    .ensureAlpha()
    .extractChannel('alpha')
    .raw()
    .toBuffer()
  if (!sample.some((a) => a > 0)) throw Error('Empty image')
  if (kind === 'logo' && (!sample.some((a) => a < 32) || !sample.some((a) => a > 128)))
    throw Error('Opaque logo')
  const bytes =
    meta.format === 'webp' && !meta.exif && !meta.xmp
      ? input
      : await source
          .rotate()
          .webp({ quality: 100, lossless: kind === 'logo' })
          .toBuffer()
  const { width, height, hasAlpha } = await sharp(bytes).metadata()
  return { bytes, info: dimensions(kind, width, height, bytes.length, hasAlpha) }
}

async function setArtwork(
  game: Snapshot,
  kind: ArtworkKind,
  store: Store,
  request: Request
): Promise<Reply> {
  const { apply = false, replace = false } = request
  const id = game._id
  const image = await localImage(request.file!, kind).catch(() => null)
  if (!image)
    return {
      ok: false,
      error: {
        code: 'INVALID_FILE',
        message:
          'Expected a static local PNG, JPEG or WebP (32 MiB, 25 MP max). Logos must have a transparent background.'
      }
    }
  const { info: current, same } = await inspect(game, kind, store, image.bytes)
  const data = { id, kind, applied: apply, changed: 0, current, candidate: image.info }
  if (same) return { ok: true, data: { ...data, status: 'unchanged' } }
  if (current.status !== 'missing' && !replace)
    return {
      ok: false,
      error: { code: 'CONFLICT', message: 'Review the current image before using --replace.' },
      data: { ...data, applied: false }
    }
  if (!apply) return { ok: true, data: { ...data, status: 'would-set' } }
  if (!game._rev || !(await store.write(id, kind, image.bytes, game._rev)))
    return { ok: false, error: { code: 'CONFLICT', message: 'Game changed. Read it again.' } }
  return { ok: true, data: { ...data, status: 'set', changed: 1 } }
}

async function preview(game: Snapshot, kind: ArtworkKind, store: Store): Promise<Reply> {
  const id = game._id
  if (!hasImage(game, kind))
    return { ok: false, error: { code: 'NOT_FOUND', message: 'No image in this slot.' } }
  try {
    const source = await store.read(id, kind)
    if (source) {
      const { data, info } = await sharp(source)
        .rotate()
        .resize(768, 768, { fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 82 })
        .toBuffer({ resolveWithObject: true })
      return {
        ok: true,
        data: {
          id,
          kind,
          mime: 'image/webp',
          width: info.width,
          height: info.height,
          base64: data.toString('base64')
        }
      }
    }
  } catch {
    // A damaged attachment must never fall back to a different kind of artwork.
  }
  return {
    ok: false,
    error: { code: 'INVALID_IMAGE', message: 'Could not decode the stored image.' }
  }
}

export async function runArtwork(
  request: Request,
  games: Snapshot[],
  store: Store
): Promise<Reply> {
  const selected = kinds.filter((kind) => !request.kind || request.kind === kind)
  if (!selected.length)
    return { ok: false, error: { code: 'USAGE', message: 'Expected cover, background or logo.' } }
  if (request.command === 'art preview') return preview(games[0], selected[0], store)
  if (request.command === 'art set') return setArtwork(games[0], selected[0], store, request)
  const items: (Info & { id: string; name: string; kind: ArtworkKind })[] = []
  let attention = 0
  // Inspect the stored assets one by one. A fallback image or a tile in the
  // renderer says nothing about the presence or size of the original slot.
  for (const game of games) {
    for (const kind of selected) {
      const { info } = await inspect(game, kind, store)
      const review =
        info.status !== 'present' || info.belowTarget || (kind === 'logo' && !info.hasAlpha)
      if (review) attention++
      if (!request.issues || review)
        items.push({ id: game._id, name: game.metadata.name, kind, ...info })
    }
  }
  return { ok: true, data: { checked: games.length * selected.length, attention, targets, items } }
}

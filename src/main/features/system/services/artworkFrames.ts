import { readFile, rename, unlink, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { Mutex } from 'async-mutex'
import type { ArtworkFrame, ArtworkFrames } from '@appTypes/artworkFrame'
import type { Request } from '../../cli/commands'
import type { Reply } from '../../cli/transport'

type Game = { _id: string; _attachments?: Record<string, { digest?: string }> }

export function framesFile(userData: string): string {
  return join(userData, 'big-picture.json')
}

function validInset(value: unknown): value is NonNullable<ArtworkFrame['inset']> {
  return (
    Array.isArray(value) &&
    value.length === 4 &&
    value.every((n) => Number.isInteger(n) && n >= 0) &&
    value[0] + value[2] < 100 &&
    value[1] + value[3] < 100
  )
}

export async function readFrames(file: string): Promise<ArtworkFrames> {
  try {
    const frames: ArtworkFrames = JSON.parse(await readFile(file, 'utf8'))
    if (!frames || typeof frames !== 'object' || Array.isArray(frames))
      throw Error('Invalid frames')
    for (const [id, frame] of Object.entries(frames)) {
      if (
        !id ||
        id === '__proto__' ||
        typeof frame?.background !== 'string' ||
        !frame.background ||
        Object.keys(frame).some(
          (key) => !['background', 'x', 'y', 'inset', 'hideLogo'].includes(key)
        ) ||
        (frame.inset !== undefined && !validInset(frame.inset)) ||
        (frame.hideLogo !== undefined && frame.hideLogo !== true) ||
        [frame.x, frame.y].some(
          (v) => v !== undefined && (!Number.isInteger(v) || v < 0 || v > 100)
        )
      )
        throw Error('Invalid frame')
    }
    return frames
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return {}
    throw error
  }
}

// One writer for the whole file, even when agents submit several edits together.
const editLock = new Mutex()
export async function frameArtwork(
  file: string,
  game: Game,
  request: Request,
  notify: (frames: ArtworkFrames) => void,
  preview: (next: ArtworkFrame) => Promise<unknown>
): Promise<Reply> {
  const id = game._id
  const inset = request.inset === 'auto' ? undefined : request.inset?.split(',').map(Number)
  if (inset && !validInset(inset))
    return {
      ok: false,
      error: { code: 'USAGE', message: 'Insets must leave a visible part of the image.' }
    }
  const digest = game._attachments?.['images/background.webp']?.digest
  if (id === '__proto__' || !digest)
    return { ok: false, error: { code: 'NOT_FOUND', message: 'No background.' } }
  return editLock.runExclusive(async (): Promise<Reply> => {
    let frames: ArtworkFrames
    try {
      frames = await readFrames(file)
    } catch {
      return {
        ok: false,
        error: {
          code: 'INVALID_LAYOUT',
          message: 'Cannot read big-picture.json. Check the local framing preferences.'
        }
      }
    }

    const stored = Object.hasOwn(frames, id) ? frames[id] : undefined
    const { background, ...options } = stored ?? {}
    const current = background === digest ? options : {}
    const next: ArtworkFrame = request.reset ? {} : { ...current }
    for (const axis of ['x', 'y'] as const) {
      const value = request[axis]
      if (value === 'auto') delete next[axis]
      else if (value !== undefined) next[axis] = Number(value)
    }
    if (request.logo === 'hide') next.hideLogo = true
    else if (request.logo === 'auto') delete next.hideLogo
    if (inset?.some(Boolean)) next.inset = inset
    else if (request.inset) delete next.inset

    const applied = !!request.apply
    let sheet: unknown
    if (request.sheet) {
      try {
        sheet = await preview(next)
      } catch {
        return {
          ok: false,
          error: { code: 'INVALID_IMAGE', message: 'Could not render the background preview.' }
        }
      }
    }
    const data = { id, current, next, applied, changed: 0, sheet }
    const result = Object.keys(next).length ? { background: digest, ...next } : undefined
    const edit = request.reset || request.logo || request.inset || request.x || request.y
    if (!edit || isDeepStrictEqual(stored, result))
      return { ok: true, data: { ...data, status: 'unchanged' } }
    if (!applied) return { ok: true, data: { ...data, status: 'would-set' } }

    if (result) frames[id] = result
    else delete frames[id]
    const temporary = file + '.' + randomUUID() + '.tmp'
    try {
      await writeFile(temporary, JSON.stringify(frames, null, 2) + '\n', { flag: 'wx' })
      await rename(temporary, file)
    } catch (error) {
      await unlink(temporary).catch(() => {})
      throw error
    }
    notify(frames)
    return { ok: true, data: { ...data, status: 'set', changed: 1 } }
  })
}

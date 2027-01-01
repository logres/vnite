import { createHash, randomUUID } from 'node:crypto'
import { readFile, rename, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { Mutex } from 'async-mutex'
import type { Reply } from './transport'
import type { Entry, describe } from './commands'

interface Item {
  id: string
  name: string
  originalName: string
  token: string
  reason: 'new' | 'background-changed'
  hasBackground: boolean
  bgm: string
}

export interface LibraryReview {
  pending: (id?: string) => Promise<Item[]>
  matches: (game: Entry['game'], expected: string) => boolean
  done: (id: string, expected: string, apply: boolean) => Promise<Reply>
}

function background(
  game: Entry['game'] & { _attachments?: Record<string, { digest?: string }> }
): string | null {
  return game._attachments?.['images/background.webp']?.digest ?? null
}

function token(game: Entry['game']): string {
  return createHash('sha256')
    .update(JSON.stringify([game._id, background(game)]))
    .digest('hex')
}

async function readReview(file: string): Promise<Map<string, string>> {
  const data = JSON.parse(await readFile(file, 'utf8'))
  const values = data?.reviewed
  if (data?.version !== 1 || !values || typeof values !== 'object' || Array.isArray(values))
    throw Error('Invalid review file')
  const reviewed = new Map<string, string>()
  for (const [id, value] of Object.entries(values)) {
    if (!id || typeof value !== 'string' || !/^[a-f0-9]{64}$/.test(value))
      throw Error('Invalid review entry')
    reviewed.set(id, value)
  }
  return reviewed
}

async function saveReview(file: string, reviewed: Map<string, string>): Promise<void> {
  const temporary = file + '.' + randomUUID() + '.tmp'
  const data = { version: 1, reviewed: Object.fromEntries(reviewed) }
  try {
    await writeFile(temporary, JSON.stringify(data, null, 2) + '\n', { flag: 'wx' })
    await rename(temporary, file)
  } catch (error) {
    await unlink(temporary).catch(() => {})
    throw error
  }
}

export async function openReview(
  userData: string,
  games: (id?: string) => Promise<Entry[]>,
  details: typeof describe
): Promise<LibraryReview> {
  const file = join(userData, 'library-review.json')
  const edits = new Mutex()
  try {
    await readReview(file)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    // Only the first launch needs a baseline. Do not probe drives or decode any artwork.
    const initial = new Map<string, string>()
    for (const { game, local } of await games()) {
      if (local?.path?.gamePath || local?.utils?.markPath) initial.set(game._id, token(game))
    }
    await saveReview(file, initial)
  }

  return {
    matches: (game, expected) => token(game) === expected,
    async pending(id) {
      const reviewed = await readReview(file)
      const items: Item[] = []
      for (const entry of await games(id)) {
        const { game } = entry
        if (!entry.local?.path?.gamePath && !entry.local?.utils?.markPath) continue
        const current = token(game)
        const previous = reviewed.get(game._id)
        if (previous === current) continue
        const info = await details(entry)
        if (!info.installed) continue
        items.push({
          id: game._id,
          name: info.name,
          originalName: info.originalName,
          token: current,
          reason: previous ? 'background-changed' : 'new',
          hasBackground: background(game) !== null,
          bgm: info.bgm.status
        })
      }
      return items
    },
    done: (id, expected, applied) =>
      edits.runExclusive(async (): Promise<Reply> => {
        const [entry] = await games(id)
        if (!entry) return { ok: false, error: { code: 'NOT_FOUND', message: 'Game not found.' } }
        if (!(await details(entry)).installed)
          return {
            ok: false,
            error: { code: 'NOT_INSTALLED', message: 'No local game available.' }
          }
        if (token(entry.game) !== expected)
          return {
            ok: false,
            error: { code: 'CONFLICT', message: 'Background changed. Run review pending again.' }
          }
        const reviewed = await readReview(file)
        const data = { id, applied, changed: 0 }
        if (reviewed.get(id) === expected)
          return { ok: true, data: { ...data, status: 'unchanged' } }
        if (!applied) return { ok: true, data: { ...data, status: 'would-mark' } }
        reviewed.set(id, expected)
        await saveReview(file, reviewed)
        return { ok: true, data: { ...data, status: 'marked', changed: 1 } }
      })
  }
}

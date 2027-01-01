import { stat } from 'node:fs/promises'
import { parseArgs } from 'node:util'
import { normalize } from 'node:path'
import { fileTypeFromFile } from 'file-type'
import type { configLocalDocs, gameDoc, gameLocalDoc } from '@appTypes/models'
import type { OverallScanProgress } from '@appTypes/utils'
import type { GameScanner } from '../adder/services/scanner'
import type { Reply } from './transport'
import type { LibraryReview } from './review'

export type Entry = { game: gameDoc; local?: gameLocalDoc }
interface Library {
  review?: LibraryReview
  artwork: (request: Request, games: gameDoc[]) => Promise<Reply>
  localThemes: (dir: string) => Promise<string[]>
  bind: (snapshot: gameLocalDoc, file: string) => Promise<boolean>
  games: (query?: string, id?: string) => Promise<Entry[]>
  version: string
  scanner: Pick<
    GameScanner,
    'getScanProgress' | 'previewScan' | 'startScan' | 'scanSpecificScanner'
  >
  settings: () => Promise<configLocalDocs['game']['scanner']>
}

function fail(code: string, message: string, data?: unknown): Reply {
  return { ok: false, error: { code, message }, data }
}

function success(data: unknown): Reply {
  return { ok: true, data }
}

const flags = {
  token: { type: 'string' },
  inset: { type: 'string' },
  x: { type: 'string' },
  y: { type: 'string' },
  logo: { type: 'string' },
  reset: { type: 'boolean' },
  sheet: { type: 'boolean' },
  kind: { type: 'string' },
  issues: { type: 'boolean' },
  file: { type: 'string' },
  replace: { type: 'boolean' },
  query: { type: 'string' },
  id: { type: 'string' },
  'missing-bgm': { type: 'boolean' },
  scanner: { type: 'string' },
  apply: { type: 'boolean' },
  'dry-run': { type: 'boolean' },
  json: { type: 'boolean' }
} as const

export type Request = { command: string } & ReturnType<
  typeof parseArgs<{ options: typeof flags }>
>['values']

function parse(argv: string[]): Request | undefined {
  const { values, positionals, tokens } = parseArgs({
    args: argv,
    options: flags,
    allowPositionals: true,
    tokens: true
  })
  const command = positionals.join(' ')
  const allowed: Record<string, string[]> = {
    status: [],
    'review pending': ['id'],
    'review done': ['id', 'token', 'apply', 'dry-run'],
    'art audit': ['id', 'kind', 'issues'],
    'art frame': ['id', 'x', 'y', 'inset', 'logo', 'reset', 'sheet', 'token', 'apply', 'dry-run'],
    'art preview': ['id', 'kind'],
    'art set': ['id', 'kind', 'file', 'replace', 'token', 'apply', 'dry-run'],
    'bgm fill': ['id', 'apply', 'dry-run'],
    'bgm set': ['id', 'file', 'replace', 'apply', 'dry-run'],
    games: ['id', 'query', 'missing-bgm'],
    scan: ['scanner', 'apply', 'dry-run']
  }
  if (!Object.hasOwn(allowed, command) || (values.apply && values['dry-run'])) return
  if (values.id && values.query) return
  if (values.token !== undefined && !/^[a-f0-9]{64}$/.test(values.token)) return
  if (values.token && command === 'art set' && values.kind !== 'background') return
  if (command === 'review done' && (!values.id || !values.token)) return
  if (command === 'art frame') {
    if (values.sheet && values.apply) return
    const edits = [values.x, values.y, values.inset, values.logo].some(
      (value) => value !== undefined
    )
    if (!values.id || (values.reset && edits) || (values.apply && !edits && !values.reset)) return
    if (values.inset !== undefined && !/^(auto|[1-9]?\d(?:,[1-9]?\d){3})$/.test(values.inset))
      return
    if (values.logo !== undefined && !['auto', 'hide'].includes(values.logo)) return
    for (const coordinate of [values.x, values.y]) {
      if (coordinate !== undefined && !/^(auto|100|[1-9]?\d)$/.test(coordinate)) return
    }
  }
  if ((command === 'art preview' || command === 'art set') && !(values.id && values.kind)) return
  if ((command === 'bgm set' || command === 'art set') && !(values.id && values.file)) return
  const seen = new Set<string>()
  for (const option of tokens) {
    if (option.kind !== 'option') continue
    if (
      seen.has(option.name) ||
      (option.name !== 'json' && !allowed[command].includes(option.name))
    )
      return
    if (option.value !== undefined && !option.value.trim()) return
    seen.add(option.name)
  }
  return { command, ...values }
}

type ScanSummary = Pick<OverallScanProgress, 'status' | 'scannedGames' | 'gamesAdded'> & {
  processedFolders: number
  totalFolders: number
  failedFolders: { scannerId: string; path: string; error: string }[]
}

function summary(progress: OverallScanProgress): ScanSummary {
  const scanners = Object.values(progress.scannerProgresses)
  return {
    status: progress.status,
    scannedGames: progress.scannedGames,
    gamesAdded: progress.gamesAdded,
    processedFolders: scanners.reduce((n, scanner) => n + scanner.processedFolders, 0),
    totalFolders: scanners.reduce((n, scanner) => n + scanner.totalFolders, 0),
    failedFolders: Object.entries(progress.scannerProgresses).flatMap(([scannerId, value]) =>
      value.failedFolders.map(({ path, error }) => ({ scannerId, path, error }))
    )
  }
}

function localPath(value?: string): value is string {
  return (
    !!value &&
    (process.platform === 'win32'
      ? /^[a-z]:[\\/][^:\0]*$/i.test(value)
      : /^\/(?![\\/])/.test(value))
  )
}

async function exists(file?: string, requireAudio = false): Promise<boolean> {
  if (!localPath(file)) return false
  const info = await stat(file).catch(() => undefined)
  return (
    !!info && (requireAudio ? info.isFile() && info.size > 0 : info.isFile() || info.isDirectory())
  )
}

// Scans register a folder before a launcher is chosen. An explicit, missing
// executable still means the local copy is unavailable, even if the folder remains.
async function installedLocally(local?: gameLocalDoc): Promise<boolean> {
  if (local?.path?.gamePath) return exists(local.path.gamePath)
  const folder = local?.utils?.markPath
  return (
    localPath(folder) &&
    (await stat(folder).then(
      (info) => info.isDirectory(),
      () => false
    ))
  )
}

interface GameInfo {
  id: string
  name: string
  originalName: string
  vndbId: string
  installed: boolean
  directory: string | null
  bgm: {
    status: 'missing' | 'remote' | 'present' | 'broken'
    path: string | null
    title?: string
    artist?: string
  }
}

export async function describe({ game, local }: Entry): Promise<GameInfo> {
  const audio = local?.path?.bgmAudio
  const metadata = game.metadata
  const status = !audio
    ? 'missing'
    : /^https:\/\//i.test(audio)
      ? 'remote'
      : (await exists(audio, true))
        ? 'present'
        : 'broken'
  return {
    id: game._id,
    name: metadata.name,
    originalName: metadata.originalName,
    vndbId: metadata.vndbId,
    installed: await installedLocally(local),
    directory: local?.utils?.markPath || null,
    bgm: {
      status,
      path: localPath(audio) ? audio : null,
      title: metadata.bgm?.title,
      artist: metadata.bgm?.artist
    }
  }
}

async function audioFile(file: string): Promise<boolean> {
  if (!localPath(file) || !/\.(mp3|m4a|ogg|flac|wav|opus|webm)$/i.test(file)) return false
  if (!(await exists(file, true))) return false
  const media = await fileTypeFromFile(file).catch(() => undefined)
  return !!media && (media.mime.startsWith('audio/') || media.ext === 'webm')
}

async function setTrack(
  library: Library,
  entry: Entry,
  file: string,
  apply = false,
  replace = false
): Promise<Reply> {
  const { game, local } = entry
  if (!local?.path || !(await installedLocally(local)))
    return fail('NOT_INSTALLED', 'No local game available.')
  if (!(await audioFile(file)))
    return fail('INVALID_FILE', 'Expected an absolute path to a supported local audio file.')
  const current = local.path.bgmAudio
  const next = normalize(file)
  const same =
    current &&
    (process.platform === 'win32'
      ? normalize(current).toLowerCase() === next.toLowerCase()
      : normalize(current) === next)
  const data = { id: game._id, file: next, applied: apply, changed: 0 }
  if (same) return success({ ...data, status: 'unchanged' })
  if (current && !replace)
    return fail('CONFLICT', 'An assignment exists. Review it before using --replace.')
  if (!apply) return success({ ...data, status: 'would-set' })
  if (!(await library.bind(local, next)))
    return fail('CONFLICT', 'Game changed during validation. Read it again.')
  return success({ ...data, status: 'set', changed: 1 })
}

async function fillTracks(
  library: Library,
  rows: Entry[],
  { id, apply = false }: Request
): Promise<Reply> {
  const items: {
    id: string
    name: string
    status: string
    file?: string
    candidates?: string[]
  }[] = []
  let changed = 0,
    failed = 0
  for (const { game, local } of rows) {
    if (!local?.path || !(await installedLocally(local))) {
      if (id) return fail('NOT_INSTALLED', 'No local game available.')
      continue
    }
    const entry = { id: game._id, name: game.metadata.name }
    if (local.path.bgmAudio) {
      items.push({ ...entry, status: 'protected' })
      continue
    }
    try {
      const dir = local.utils?.markPath
      const candidates = localPath(dir) ? await library.localThemes(dir) : []
      if (candidates.length !== 1) {
        items.push({ ...entry, status: candidates.length ? 'ambiguous' : 'no-match', candidates })
        continue
      }
      const [file] = candidates
      if (!(await audioFile(file))) {
        items.push({ ...entry, file, status: 'invalid' })
        failed++
      } else if (!apply) items.push({ ...entry, file, status: 'would-set' })
      else if (await library.bind(local, file)) {
        items.push({ ...entry, file, status: 'set' })
        changed++
      } else {
        items.push({ ...entry, status: 'conflict' })
        failed++
      }
    } catch {
      items.push({ ...entry, status: 'error' })
      failed++
    }
  }
  const data = { applied: apply, changed, failed, items }
  return failed ? fail('PARTIAL', 'Some local tracks need attention.', data) : success(data)
}

async function reviewSummary(
  review?: LibraryReview
): Promise<
  | { pending: number; newGames: number; changedBackgrounds: number }
  | { pending: null; error: string }
> {
  const items = await review?.pending().catch(() => null)
  if (!items) return { pending: null, error: 'REVIEW_UNAVAILABLE' }
  const newGames = items.filter((item) => item.reason === 'new').length
  return { pending: items.length, newGames, changedBackgrounds: items.length - newGames }
}

export async function runCli(argv: string[], library: Library): Promise<Reply> {
  let request
  try {
    request = parse(argv)
  } catch {
    return fail('USAGE', 'Invalid options. See vnite-cli help.')
  }
  if (!request) return fail('USAGE', 'Invalid command or options. See vnite-cli help.')
  try {
    const { command, scanner: id, apply } = request
    if (command.startsWith('review ')) {
      const unavailable = fail('REVIEW_UNAVAILABLE', 'Check library-review.json and Vnite logs.')
      if (!library.review) return unavailable
      try {
        if (command === 'review done')
          return await library.review.done(request.id!, request.token!, !!apply)
        const items = await library.review.pending(request.id)
        return success({ count: items.length, items })
      } catch {
        return unavailable
      }
    }
    if (command === 'games' || command.startsWith('bgm ') || command.startsWith('art ')) {
      const rows = (await library.games(request.query, request.id)).filter(
        ({ game }) => !request.id || game._id === request.id
      )
      if (request.id && !rows.length) return fail('NOT_FOUND', 'Game not found.')
      if (command.startsWith('art ')) {
        if (request.file && !localPath(request.file))
          return fail('INVALID_FILE', 'Expected an absolute local path.')
        const installed: gameDoc[] = []
        for (const { game, local } of rows) {
          if (await installedLocally(local)) installed.push(game)
        }
        if (request.id && !installed.length)
          return fail('NOT_INSTALLED', 'No local game available.')
        if (request.token) {
          if (!library.review)
            return fail('REVIEW_UNAVAILABLE', 'Check library-review.json and Vnite logs.')
          if (!library.review.matches(installed[0], request.token))
            return fail('CONFLICT', 'Background changed. Run review pending again.')
        }
        return await library.artwork(request, installed)
      }
      if (command === 'bgm fill') return await fillTracks(library, rows, request)
      if (command === 'bgm set')
        return await setTrack(library, rows[0], request.file!, apply, request.replace)
      const games: GameInfo[] = []
      for (const row of rows) {
        const item = await describe(row)
        if (
          !request['missing-bgm'] ||
          (item.installed && ['missing', 'broken'].includes(item.bgm.status))
        )
          games.push(item)
      }
      return success({ count: games.length, games })
    }
    const { scanner } = library
    const config = await library.settings()
    const current = scanner.getScanProgress()
    if (command === 'status') {
      return success({
        appVersion: library.version,
        review: await reviewSummary(library.review),
        scanners: Object.entries(config.list).map(([key, entry]) => ({
          id: key,
          path: entry.path,
          dataSource: entry.dataSource
        })),
        scan: summary(current)
      })
    }
    if (id !== undefined && !Object.hasOwn(config.list, id))
      return fail('NOT_FOUND', 'Scanner not found.')
    if (current.status === 'scanning') return fail('BUSY', 'A library scan is already running.')
    if (Object.keys(config.list).length === 0)
      return fail('NOT_CONFIGURED', 'No scanners configured.')
    if (!apply) return success({ applied: false, ...(await scanner.previewScan(config, id)) })
    if (id === undefined) await scanner.startScan()
    else await scanner.scanSpecificScanner(id)
    const result = scanner.getScanProgress()
    const data = { applied: true, ...summary(result) }
    if (result.status === 'error')
      return fail('SCAN_FAILED', result.errorMessage || 'Scan failed.', data)
    if (result.status !== 'completed')
      return fail('CANCELLED', 'Scan interrupted. Check status.', data)
    if (data.failedFolders.length)
      return fail('PARTIAL', 'Some folders could not be imported.', data)
    return success(data)
  } catch {
    return fail('FAILED', 'Could not access the library. Check Vnite logs.')
  }
}

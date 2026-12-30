import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { compileFunction } from 'node:vm'
import ts from 'typescript'
import * as paths from '../src/main/utils/pathUtils.ts'

// Exercise the real scanner through its IPC surface, with no Electron, network or user database.
const { outputText } = ts.transpileModule(
  readFileSync(new URL('../src/main/features/adder/services/scanner.ts', import.meta.url), 'utf8'),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }
)
const load = compileFunction(outputText, ['require', 'exports', 'Date'])

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- Node runs these fixtures as JavaScript.
function fixture(names, existing = {}) {
  const calls = new Map()
  const sent = []
  const events = []
  const added = []
  const config = {
    ignoreList: [],
    list: { home: { path: '/games', dataSource: 'test', targetCollection: 'none' } }
  }
  let now = 1_800_000
  const folders = names.map((name) => ({ name, dirPath: '/games/' + name }))
  const scraper = { searchGames: async (_, name) => (name === 'unknown' ? [] : [{ id: name }]) }
  const database = {
    getAllGamesLocal: async () =>
      Object.entries(existing).map(([dir, _id]) => ({ _id, utils: { rootPath: dir } })),
    findExistingGameIdByPath: async (folder) => existing[folder],
    getGameLocalValue: async () => ''
  }
  const modules = {
    'electron-log/main': {
      default: { info: () => undefined, warn: () => undefined, error: () => undefined }
    },
    events: { EventEmitter },
    'fs-extra': { pathExists: async () => true },
    path,
    '~/core/database': {
      GameDBManager: database,
      ConfigDBManager: {
        getConfigLocalValue: async (key) => (key === 'game.scanner' ? config : config.list)
      }
    },
    '~/core/events': {
      eventBus: { emit: (key, data) => events.push([key, structuredClone(data)]) }
    },
    '~/core/ipc': {
      ipcManager: {
        handle: (key, fn) => calls.set(key, fn),
        send: (key, data) => sent.push([key, structuredClone(data)])
      }
    },
    '~/features/scraper': { scraperManager: scraper },
    '~/index': { isGamesLoaded: () => true },
    '~/utils': {
      ...paths,
      getGameFolders: async () => {
        now += 127
        return folders
      }
    },
    './adder': {
      addGameToDB: async (opts) => {
        added.push(opts.dirPath)
        return opts.dataSourceId
      }
    }
  }
  const exports = {}
  load((id) => modules[id], exports, { now: () => now })
  // eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- Forward the IPC reply.
  const invoke = (key, ...args) => calls.get('scanner:' + key)(null, ...args)
  return {
    invoke,
    sent,
    events,
    added,
    config,
    scraper,
    database,
    modules,
    scanner: exports.GameScannerManager
  }
}

test('rechecking 25 local titles counts no additions and excludes time between scans', async () => {
  const games = Array.from({ length: 25 }, (_, i) => 'title-' + i)
  const existing = Object.fromEntries(games.map((g) => ['/games/' + g, g]))
  const { invoke, events, added } = fixture(games, existing)
  const progress = await invoke('scan-all')
  assert.equal(progress.status, 'completed')
  assert.equal(progress.scannedGames, 25)
  assert.deepEqual(added, [])
  assert.deepEqual(events.at(-1), [
    'scanner:completed',
    {
      scannerId: 'all',
      scannedGames: 25,
      gamesAdded: 0,
      duration: 127,
      failedFolders: 0,
      totalProcessed: 25
    }
  ])
  assert.equal(progress.gamesAdded, 0)
})

test('manual checks report distinct games, new entries and failures separately', async () => {
  const { invoke, events, added } = fixture(['old', 'copy', 'new', 'unknown'], {
    '/games/old': 'old',
    '/games/copy': 'old'
  })
  const progress = await invoke('scan-scanner', 'home')
  assert.deepEqual(added, ['/games/new'])
  assert.equal(progress.scannedGames, 2)
  assert.equal(progress.gamesAdded, 1)
  assert.equal(progress.scannerProgresses.home.failedFolders.length, 1)
  assert.deepEqual(
    events.map(([name]) => name),
    ['scanner:started', 'scanner:completed']
  )
  assert.deepEqual(events.at(-1)[1], {
    scannerId: 'home',
    scannedGames: 2,
    gamesAdded: 1,
    duration: 127,
    failedFolders: 1,
    totalProcessed: 4
  })
})

test('two starts in one tick reserve just one scan, even while settings load', async () => {
  const { invoke, sent, added } = fixture(['one'])
  await Promise.all([invoke('scan-all'), invoke('scan-scanner', 'home')])
  assert.deepEqual(added, ['/games/one'])
  assert.equal(sent.filter(([name]) => name === 'scanner:scan-start').length, 1)
})

test('stopping on the last folder drops late search results, including after a restart', async () => {
  const { invoke, sent, scraper, added, events } = fixture(['one'])
  const started = Promise.withResolvers()
  const pending = Promise.withResolvers()
  scraper.searchGames = () => {
    started.resolve()
    return pending.promise
  }
  const oldScan = invoke('scan-all')
  await started.promise
  const stopped = await invoke('stop-scan')
  assert.equal(stopped.status, 'idle')
  assert.equal(sent.at(-1)[0], 'scanner:scan-stopped')
  scraper.searchGames = async () => [{ id: 'new' }]
  await invoke('scan-all')
  const completed = structuredClone(await invoke('get-progress'))
  pending.resolve([{ id: 'old' }])
  await oldScan
  assert.deepEqual(await invoke('get-progress'), completed)
  assert.deepEqual(added, ['/games/one'])
  assert.equal(sent.at(-1)[0], 'scanner:scan-completed')
  assert.equal(events.filter(([key]) => key === 'scanner:completed').length, 1)
})

test('stopping while preparing new artwork cancels the pending import before it can write', async () => {
  const { invoke, modules, sent } = fixture(['one'])
  const ready = Promise.withResolvers()
  const pending = Promise.withResolvers()
  const writes = []
  modules['./adder'].addGameToDB = async ({ signal }) => {
    ready.resolve()
    await pending.promise
    signal?.throwIfAborted()
    writes.push('one')
    return 'one'
  }
  const run = invoke('scan-scanner', 'home')
  await ready.promise
  await invoke('stop-scan')
  pending.resolve()
  await run
  assert.deepEqual(writes, [])
  assert.equal(sent.at(-1)[0], 'scanner:scan-stopped')
  assert.equal((await invoke('get-progress')).status, 'idle')
})

test('a settled library only reads game paths once and coalesces progress updates', async () => {
  const games = Array.from({ length: 250 }, (_, i) => 'title-' + i)
  const existing = Object.fromEntries(games.map((g) => ['/games/' + g, g]))
  const { invoke, sent, database } = fixture(games, existing)
  let reads = 0
  for (const key of ['getAllGamesLocal', 'findExistingGameIdByPath']) {
    const original = database[key]
    database[key] = (...args) => {
      reads++
      return original(...args)
    }
  }
  const progress = await invoke('scan-all')
  assert.equal(progress.scannedGames, 250)
  assert.equal(progress.scannerProgresses.home.processedFolders, 250)
  assert.equal(reads, 1)
  assert.ok(sent.filter(([key]) => key === 'scanner:scan-progress').length <= 3)
  assert.equal(sent.at(-1)[0], 'scanner:scan-completed')
})

test('local roots respect boundaries, duplicates, executable paths, and the original database order', () => {
  const find = paths.gamePathLookup([
    { _id: 'first', utils: { rootPath: '/games/one/' } },
    { _id: 'child', utils: { rootPath: '/games/one/sub' } },
    { _id: 'other', path: { gamePath: '/games/two/start.exe' } },
    { _id: 'fallback', utils: { markPath: '/games/third' } },
    { _id: 'missing' },
    { _id: 'duplicate', utils: { rootPath: '/games/one' } }
  ])
  assert.equal(find('/games/one/sub/bin'), 'first')
  assert.equal(find('/games/one'), 'first')
  assert.equal(find('/games/onePlus'), null)
  assert.equal(find('/games/two'), 'other')
  assert.equal(find('/games/third/data'), 'fallback')
  assert.equal(find('/games/ONE'), process.platform === 'win32' ? 'first' : null)
})

test('one root shows partial progress and a partial second root increments the overall bar', async () => {
  const { scanPercent } = await import('../src/renderer/src/pages/GameScannerManager/progress.ts')
  const root = { status: 'scanning', processedFolders: 5, totalFolders: 25 }
  const state = {
    totalScanners: 1,
    processedScanners: 0,
    currentScannerId: 'home',
    scannerProgresses: { home: root },
    status: 'scanning'
  }
  assert.equal(scanPercent(state), 20)
  assert.equal(scanPercent({ ...state, totalScanners: 2, processedScanners: 1 }), 60)
  root.processedFolders = 249
  root.totalFolders = 250
  assert.equal(scanPercent(state), 99)
  root.status = 'completed'
  assert.equal(scanPercent({ ...state, status: 'completed', processedScanners: 1 }), 100)
  assert.equal(scanPercent({ ...state, status: 'idle', totalScanners: 0 }), 0)
})

test('two repairs for the same folder create one game and leave other failures alone', async () => {
  const { invoke, added, scraper, events } = fixture(['first', 'second'])
  scraper.searchGames = async () => []
  await invoke('scan-all')
  // eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- Use the same IPC call twice.
  const fix = () => invoke('fix-folder', '/games/first', 'chosen', 'test')
  await Promise.all([fix(), fix()])
  const result = await invoke('get-progress')
  assert.deepEqual(added, ['/games/first'])
  assert.equal(result.gamesAdded, 1)
  assert.equal(result.scannedGames, 1)
  assert.deepEqual(
    result.scannerProgresses.home.failedFolders.map((f) => f.path),
    ['/games/second']
  )
  assert.equal(events.filter(([key]) => key === 'scanner:folder-fixed').length, 1)
})

test('repair rechecks a folder already added outside the scanner', async () => {
  const { invoke, added, database } = fixture(['unknown'])
  await invoke('scan-all')
  database.findExistingGameIdByPath = async () => 'other'
  const result = await invoke('fix-folder', '/games/unknown', 'manual', 'test')
  assert.deepEqual(added, [])
  assert.equal(result.gamesAdded, 0)
  assert.equal(result.scannedGames, 1)
  assert.deepEqual(result.scannerProgresses.home.failedFolders, [])
})

test('a stopped scan finishing a database write cannot duplicate it on immediate rescan', async () => {
  const { invoke, modules, database } = fixture(['one'])
  const beforeWrite = Promise.withResolvers()
  const write = Promise.withResolvers()
  let id = null,
    calls = 0
  database.findExistingGameIdByPath = async () => id
  modules['./adder'].addGameToDB = async () => {
    calls++
    beforeWrite.resolve()
    await write.promise
    id = 'first'
    return id
  }
  const prior = invoke('scan-all')
  await beforeWrite.promise
  await invoke('stop-scan')
  const next = invoke('scan-all')
  await new Promise((resolve) => setImmediate(resolve))
  write.resolve()
  await prior
  const result = await next
  assert.equal(calls, 1)
  assert.equal(result.gamesAdded, 0)
  assert.equal(result.scannedGames, 1)
})

test('a repair finishing after another scan starts does not remove a different failure', async () => {
  const { invoke, modules, config } = fixture(['unknown'])
  await invoke('scan-all')
  const pending = Promise.withResolvers()
  const ready = Promise.withResolvers()
  modules['./adder'].addGameToDB = async () => {
    ready.resolve()
    return pending.promise
  }
  const fixing = invoke('fix-folder', '/games/unknown', 'manual', 'test')
  await ready.promise
  config.list.extra = { ...config.list.home, path: '/more' }
  modules['~/utils'].getGameFolders = async () => [{ name: 'unknown', dirPath: '/more/unknown' }]
  const next = await invoke('scan-scanner', 'extra')
  pending.resolve('fixed')
  await fixing
  assert.equal(next.scannedGames, 0)
  assert.equal(next.gamesAdded, 0)
  assert.equal(next.scannerProgresses.extra.failedFolders.length, 1)
})

test('CLI scan is a read-only discovery pass using the configured folders and exclusions', async () => {
  const { scanner, added, config, scraper, events, sent } = fixture(['old', 'new', 'skip'], {
    '/games/old': 'known'
  })
  config.ignoreList.push('skip')
  scraper.searchGames = () => assert.fail('preview must never use a provider')
  const { runCli } = await import('../src/main/features/cli/commands.ts')
  const api = { scanner, settings: async () => config }
  const report = await runCli(['scan'], api)
  assert.equal(report.ok, true)
  assert.equal(report.data.applied, false)
  assert.equal(report.data.known, 1)
  assert.deepEqual(report.data.pending, [{ scannerId: 'home', path: '/games/new' }])
  assert.equal(scanner.getScanProgress().status, 'idle')
  assert.deepEqual([added, events, sent], [[], [], []])
  assert.equal((await runCli(['scan', '--scanner', 'absent'], api)).error.code, 'NOT_FOUND')
  config.list = {}
  for (const args of [['scan'], ['scan', '--apply']]) {
    assert.equal((await runCli(args, api)).error?.code, 'NOT_CONFIGURED')
  }
})

test('CLI applies a selected scanner, reports failures and never acknowledges a concurrent scan', async () => {
  const { runCli } = await import('../src/main/features/cli/commands.ts')
  const { config, scanner, added, scraper } = fixture(['old', 'new', 'unknown'], {
    '/games/old': 'known'
  })
  const api = { scanner, settings: async () => config, version: 'test' }
  const status = await runCli(['status'], api)
  assert.equal(status.data.scan.status, 'idle')
  assert.equal(status.data.scanners[0].id, 'home')
  for (const args of [
    ['scan', '--apply', '--dry-run'],
    ['scan', '--scanner', 'a', '--scanner', 'b', '--apply'],
    ['scan', '--file', 'C:\\outside', '--apply'],
    ['scan', '--apply', '--force']
  ]) {
    assert.equal((await runCli(args, api)).error.code, 'USAGE')
  }
  assert.deepEqual(added, [])
  const search = scraper.searchGames
  const started = Promise.withResolvers()
  const blocked = Promise.withResolvers()
  scraper.searchGames = async (...args) => {
    started.resolve()
    await blocked.promise
    return search(...args)
  }
  const request = runCli(['scan', '--scanner', 'home', '--apply'], api)
  await started.promise
  assert.equal((await runCli(['scan', '--apply'], api)).error.code, 'BUSY')
  assert.equal((await runCli(['status'], api)).data.scan.status, 'scanning')
  blocked.resolve()
  const result = await request
  assert.equal(result.ok, false)
  assert.equal(result.error.code, 'PARTIAL')
  assert.equal(result.data.scannedGames, 2)
  assert.equal(result.data.gamesAdded, 1)
  assert.equal(result.data.failedFolders[0].path, '/games/unknown')
  assert.deepEqual(added, ['/games/new'])
})

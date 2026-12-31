import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { tmpdir } from 'node:os'
import { runCli } from '../src/main/features/cli/commands.ts'
import { frameArtwork, readFrames } from '../src/main/features/system/services/artworkFrames.ts'

/* eslint-disable @typescript-eslint/explicit-function-return-type -- JavaScript fixture helpers. */
async function setup(t) {
  const root = await mkdtemp(path.join(tmpdir(), 'vnite-frame-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const file = path.join(root, 'big-picture.json')
  const games = ['first', 'second', 'history'].map((_id) => ({
    _id,
    _attachments: { 'images/background.webp': { digest: 'md5-the-same' } }
  }))
  const notify = test.mock.fn()
  const sheet = test.mock.fn(async (next) => ({ previewed: next }))
  const library = {
    games: async () =>
      games.map((game, i) => (i === 2 ? { game } : { game, local: { path: { gamePath: root } } })),
    artwork: (request, selected) => frameArtwork(file, selected[0], request, notify, sheet)
  }
  const run = (...args) => runCli(['art', 'frame', ...args], library)
  const first = (...args) => run('--id', 'first', ...args)
  return { root, file, games, notify, run, first, sheet }
}

test('a preview sheet uses the proposed focus, cannot be combined with writes and has no side effects', async (t) => {
  const { first, sheet, root, notify, file, run } = await setup(t)
  const preview = await first('--x', '22', '--sheet')
  assert.equal(preview.ok, true)
  assert.deepEqual(preview.data.sheet.previewed, { x: 22 })
  assert.equal(preview.data.status, 'would-set')
  assert.equal(notify.mock.callCount(), 0)
  assert.deepEqual(await readdir(root), [])
  assert.equal((await first('--reset', '--sheet', '--apply')).error.code, 'USAGE')
  assert.equal((await first('--y', '9', '--apply', '--sheet')).error.code, 'USAGE')
  assert.equal((await run('--sheet')).error.code, 'USAGE')
  assert.equal((await first('--y', '13', '--apply')).data.changed, 1)
  assert.equal(sheet.mock.callCount(), 1)
  const saved = await readFile(file, 'utf8')
  assert.deepEqual((await first('--sheet')).data.sheet.previewed, { y: 13 })
  assert.deepEqual((await first('--sheet', '--reset')).data.sheet.previewed, {})
  sheet.mock.mockImplementation(() => {
    throw Error('Attachment missing')
  })
  assert.equal((await first('--sheet')).error.code, 'INVALID_IMAGE')
  assert.equal(await readFile(file, 'utf8'), saved)
  assert.equal(notify.mock.callCount(), 1)
})

test('view insets keep the original intact and reject empty or inverted rectangles', async (t) => {
  const { first, file, games, notify } = await setup(t)
  const original = structuredClone(games)
  for (const bad of [
    '5,2,8',
    'false',
    '0,-1,1,0',
    '1.1,2,3,4',
    '90,1,10,1',
    '0,99,0,2',
    '01,2,3,4',
    '0,5,,0'
  ]) {
    assert.equal((await first('--inset', bad, '--apply')).error.code, 'USAGE', bad)
  }
  assert.equal((await first('--inset', '1,2,3,4', '--reset')).error.code, 'USAGE')
  assert.equal(notify.mock.callCount(), 0)
  const plan = await first('--inset', '0,0,24,0', '--x', '49', '--sheet')
  assert(plan.ok)
  const view = { inset: [0, 0, 24, 0], x: 49 }
  assert.deepEqual(plan.data.sheet.previewed, view)
  assert.equal((await first('--x', '49', '--inset', '0,0,24,0', '--apply')).data.changed, 1)
  assert.deepEqual((await first()).data.current, view)
  assert.deepEqual((await readFrames(file)).first, { ...view, background: 'md5-the-same' })
  assert.equal((await first('--inset', '0,0,24,0', '--apply')).data.changed, 0)
  assert.deepEqual((await first('--inset', '0,0,0,0')).data.next, { x: 49 })
  assert.deepEqual((await first('--inset', 'auto', '--apply')).data.next, { x: 49 })
  assert.deepEqual(games, original)
  assert.equal(notify.mock.callCount(), 2)
})

test('previewing a composition never touches the library or creates a settings file', async (t) => {
  const { root, games, notify, first } = await setup(t)
  const original = structuredClone(games)
  const result = await first('--x', '72', '--y', '0', '--logo', 'hide')
  assert.ok(result.ok)
  assert.deepEqual(result.data.current, {})
  assert.deepEqual(result.data.next, { x: 72, y: 0, hideLogo: true })
  assert.equal(result.data.applied, false)
  assert.equal(result.data.changed, 0)
  assert.equal(notify.mock.callCount(), 0)
  assert.deepEqual(await readdir(root), [])
  assert.deepEqual(games, original)
})

test('a local composition follows one game and one exact background, and can be reset', async (t) => {
  const { file, games, notify, run, first } = await setup(t)
  const written = await first('--x', '100', '--logo', 'hide', '--apply')
  assert.equal(written.data.changed, 1)
  assert.equal(written.data.applied, true)
  assert.deepEqual(await readFrames(file), {
    first: { background: 'md5-the-same', x: 100, hideLogo: true }
  })
  assert.deepEqual(notify.mock.calls[0].arguments[0], await readFrames(file))
  assert.equal((await first('--x', '100', '--apply')).data.changed, 0)
  assert.equal(notify.mock.callCount(), 1)
  assert.deepEqual((await first()).data.current, { x: 100, hideLogo: true })
  assert.deepEqual((await run('--id', 'second')).data.current, {})
  assert.deepEqual(
    (await first('--x', 'auto', '--y', '46', '--logo', 'auto', '--apply')).data.next,
    { y: 46 }
  )
  games[0]._attachments['images/background.webp'].digest = 'md5-new'
  assert.deepEqual((await first()).data.current, {})
  assert.equal((await first('--reset', '--apply')).data.changed, 1)
  assert.deepEqual(await readFrames(file), {})
  assert.equal((await first('--reset', '--apply')).data.changed, 0)
})

test('invalid coordinates, ambiguous write requests and missing images fail before any write', async (t) => {
  const { root, games, notify, run, first } = await setup(t)
  for (const args of [
    ['--x', '100.1'],
    ['--y', '1e1'],
    ['--x', '10.2'],
    ['--y', '-2'],
    ['--x', ' 40 '],
    ['--x', 'NaN'],
    ['--y', '101'],
    ['--logo', 'yes'],
    ['--logo', 'hide', '--reset'],
    ['--x', '1', '--x', '11'],
    ['--reset', '--dry-run'],
    ['--file', 'C:\\art.webp'],
    []
  ]) {
    assert.equal((await first(...args, '--apply')).error?.code, 'USAGE', String(args))
  }
  assert.equal((await run('--logo', 'hide', '--apply')).error.code, 'USAGE')
  assert.equal((await run('--id', 'unknown')).error.code, 'NOT_FOUND')
  assert.equal((await run('--id', 'history', '--reset', '--apply')).error.code, 'NOT_INSTALLED')
  delete games[0]._attachments
  assert.equal((await first('--logo', 'hide', '--apply')).error.code, 'NOT_FOUND')
  assert.equal(notify.mock.callCount(), 0)
  assert.deepEqual(await readdir(root), [])
})

test('concurrent edits merge the two axes and preserve other games', async (t) => {
  const { file, first, run, root } = await setup(t)
  const edits = await Promise.all([
    first('--x', '12', '--apply'),
    first('--y', '85', '--apply'),
    run('--id', 'second', '--logo', 'hide', '--apply')
  ])
  assert.ok(edits.every((edit) => edit.ok && edit.data.changed === 1))
  assert.deepEqual(await readFrames(file), {
    first: { background: 'md5-the-same', x: 12, y: 85 },
    second: { background: 'md5-the-same', hideLogo: true }
  })
  assert.deepEqual(await readdir(root), ['big-picture.json'])
})

test('a malformed local file is never overwritten or interpreted as layout styles', async (t) => {
  const { file, first, notify } = await setup(t)
  for (const raw of [
    'not json',
    '[]',
    'null',
    '{"first":null}',
    '{"first":{"x":0}}',
    '{"first":{"background":"ok","hideLogo":"no"}}',
    '{"first":{"background":"ok","y":101}}',
    '{"first":{"background":"ok","inset":[0,50,0,50]}}',
    '{"first":{"background":"ok","inset":"1,2,3,4"}}',
    '{"first":{"background":"ok","inset":[0,0,-5,2]}}',
    '{"first":{"background":"ok","inset":[1,2,3]}}',
    '{"first":{"background":"ok","x":"40%"}}',
    '{"first":{"background":"ok","unknown":1}}',
    '{"__proto__":{"background":"ok","x":5}}'
  ]) {
    await writeFile(file, raw)
    await assert.rejects(readFrames(file))
    assert.equal((await first('--logo', 'hide', '--apply')).ok, false)
    assert.equal(await readFile(file, 'utf8'), raw)
  }
  assert.equal(notify.mock.callCount(), 0)
})

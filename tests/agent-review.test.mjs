import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { runCli, describe } from '../src/main/features/cli/commands.ts'
import { openReview } from '../src/main/features/cli/review.ts'
import { frameArtwork, framesFile } from '../src/main/features/system/services/artworkFrames.ts'

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- Local library fixture.
async function library(t) {
  const root = await mkdtemp(join(tmpdir(), 'vnite-复查-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const entries = new Map()
  // eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- Minimal game document.
  const add = (id, digest, gamePath = root) => {
    const game = {
      _id: id,
      metadata: { name: '同名', originalName: id },
      _attachments: digest ? { 'images/background.webp': { digest } } : {}
    }
    entries.set(id, { game, local: { path: { gamePath } } })
    return game
  }
  add('old', 'first')
  add('automatic')
  add('history', 'past', '')
  // eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- Test library query.
  const games = async (id) => [...entries.values()].filter(({ game }) => !id || game._id === id)
  const open = async () => {
    const review = await openReview(root, games, describe)
    return (...args) =>
      runCli(args, {
        review,
        games: () => games(),
        artwork: (request, [game]) =>
          frameArtwork(
            framesFile(root),
            game,
            request,
            () => {},
            () => assert.fail('not rendering here')
          ),
        settings: async () => ({ list: {} }),
        scanner: { getScanProgress: () => ({ status: 'idle', scannerProgresses: {} }) }
      })
  }
  return { root, entries, open, add }
}

test('the first upgrade skips the old library, then reports new local games even before artwork arrives', async (t) => {
  const { root, open, add } = await library(t)
  const cli = await open()
  assert.deepEqual((await cli('review', 'pending')).data, { count: 0, items: [] })
  add('new')
  const offline = join(root, 'disconnected')
  add('offline', 'ready', offline)
  const pending = await cli('review', 'pending')
  assert.equal(pending.ok, true)
  assert.equal(pending.data.count, 1)
  const [item] = pending.data.items
  assert.equal(item.id, 'new')
  assert.equal(item.reason, 'new')
  assert.equal(item.hasBackground, false)
  assert.equal(item.bgm, 'missing')
  assert.match(item.token, /^[a-f0-9]{64}$/)
  await mkdir(offline)
  assert.equal((await cli('review', 'pending')).data.count, 2)
})

test('new and changed backgrounds survive restart together, without requeueing play time or logos', async (t) => {
  const { open, entries, add } = await library(t)
  const cli = await open()
  const current = entries.get('old').game
  current._rev = '42-other'
  current.metadata.name = 'Renamed'
  current.record = { playtime: 400 }
  current._attachments['images/logo.webp'] = { digest: 'logo' }
  assert.equal((await cli('review', 'pending')).data.count, 0)
  current._attachments['images/background.webp'].digest = 'second'
  add('new', 'first')
  const reopened = await open()
  const pending = await reopened('review', 'pending')
  assert.deepEqual(
    pending.data.items.map(({ id, reason }) => [id, reason]),
    [
      ['old', 'background-changed'],
      ['new', 'new']
    ]
  )
  const single = await reopened('review', 'pending', '--id', 'old')
  assert.deepEqual(single.data.items, pending.data.items.slice(0, 1))
  current._attachments['images/background.webp'].digest = 'first'
  assert.equal((await reopened('review', 'pending')).data.count, 1)
  entries.delete('new')
  assert.equal((await reopened('review', 'pending')).data.count, 0)
})

test('only explicit completion removes a reviewed item, even when no framing change was needed', async (t) => {
  const { open, add } = await library(t)
  const cli = await open()
  add('new')
  const [{ token }] = (await cli('review', 'pending')).data.items
  const done = ['review', 'done', '--id', 'new', '--token', token]
  assert.equal((await cli(...done)).data?.status, 'would-mark')
  assert.equal((await cli(...done, '--dry-run')).data.changed, 0)
  assert.equal((await cli('review', 'pending')).data.count, 1)
  assert.equal((await cli(...done, '--apply')).data.changed, 1)
  const opened = await open()
  assert.equal((await opened('review', 'pending')).data.count, 0)
  assert.equal((await opened(...done, '--apply')).data.changed, 0)
  add('new', 'late')
  const [late] = (await opened('review', 'pending')).data.items
  assert.equal(late.reason, 'background-changed')
  assert.notEqual(late.token, token)
  assert.equal((await opened(...done, '--apply')).error.code, 'CONFLICT')
  assert.equal((await opened('review', 'pending')).data.count, 1)
})

test('parallel confirmations keep both changes and cannot be replayed for a different game with the same image', async (t) => {
  const { open, add } = await library(t)
  const cli = await open()
  add('one', 'same')
  add('two', 'same')
  const [one, two] = (await cli('review', 'pending')).data.items
  // eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- Test command shortcut.
  const done = (id, token) => cli('review', 'done', '--id', id, '--token', token, '--apply')
  assert.equal((await done(one.id, two.token)).error.code, 'CONFLICT')
  const replies = await Promise.all([
    done(one.id, one.token),
    done(two.id, two.token),
    done(one.id, one.token)
  ])
  assert.equal(replies.filter((r) => r.ok).length, 3)
  assert.equal(
    replies.reduce((sum, r) => sum + r.data.changed, 0),
    2
  )
  const next = await open()
  assert.equal((await next('review', 'pending')).data.count, 0)
})

test('status only exposes counts and still reports scanner state if the review file is invalid', async (t) => {
  const { root, open, add } = await library(t)
  const cli = await open()
  add('new')
  add('old', 'second')
  const status = await cli('status')
  assert.deepEqual(status.data.review, { pending: 2, newGames: 1, changedBackgrounds: 1 })
  const [item] = (await cli('review', 'pending')).data.items
  const file = join(root, 'library-review.json')
  const damaged = JSON.stringify({ version: 1, reviewed: { old: 'corrupt' } })
  await writeFile(file, damaged)
  assert.equal((await cli('review', 'pending')).error.code, 'REVIEW_UNAVAILABLE')
  assert.equal(
    (await cli('review', 'done', '--id', item.id, '--token', item.token, '--apply')).error.code,
    'REVIEW_UNAVAILABLE'
  )
  const fallback = await cli('status')
  assert.equal(fallback.data.scan.status, 'idle')
  assert.deepEqual(fallback.data.review, { pending: null, error: 'REVIEW_UNAVAILABLE' })
  await assert.rejects(open())
  assert.equal(await readFile(file, 'utf8'), damaged)
})

test('a late review cannot put the previous focus on the replacement background', async (t) => {
  const { open, add } = await library(t)
  const cli = await open()
  add('new', 'picture-1')
  const [item] = (await cli('review', 'pending')).data.items
  const frame = ['art', 'frame', '--id', 'new']
  const edit = [...frame, '--x', '35', '--token', item.token, '--apply']
  assert.equal((await cli(...edit)).data?.changed, 1)
  assert.deepEqual((await cli(...frame)).data.current, { x: 35 })
  assert.equal((await cli('review', 'pending')).data.count, 1)
  add('new', 'picture-2')
  assert.equal((await cli(...edit)).error.code, 'CONFLICT')
  assert.deepEqual((await cli(...frame)).data.current, {})
  assert.equal((await cli('review', 'pending')).data.count, 1)
})

test('review writes require one exact installed game and its current token, even for replacing a background', async (t) => {
  const { open, add, entries } = await library(t)
  const cli = await open()
  add('new', 'p1')
  const [{ token }] = (await cli('review', 'pending')).data.items
  const id = ['--id', 'new']
  const args = ['review', 'done', ...id, '--token', token]
  const replace = [
    'art',
    'set',
    ...id,
    '--token',
    token,
    '--file',
    join(tmpdir(), 'test.webp'),
    '--replace',
    '--apply'
  ]
  for (const argv of [
    ['review', 'pending', '--apply'],
    ['review', 'done', '--apply'],
    ['review', 'done', ...id, '--apply'],
    [...args, '--token', token],
    [...args, '--dry-run', '--apply'],
    [...args, '--id', 'new'],
    ['review', 'done', ...id, '--token', 'garbage'],
    [...replace, '--kind', 'logo']
  ])
    assert.equal((await cli(...argv)).error?.code, 'USAGE')
  add('new', 'p2')
  assert.equal((await cli(...replace, '--kind', 'background')).error?.code, 'CONFLICT')
  entries.get('new').local.path.gamePath = ''
  assert.equal((await cli(...args, '--apply')).error.code, 'NOT_INSTALLED')
  entries.delete('new')
  assert.equal((await cli(...args, '--apply')).error.code, 'NOT_FOUND')
})

test('scanner folders enter review before a launcher is chosen, but stale explicit paths stay excluded', async (t) => {
  const { open, add, entries, root } = await library(t)
  add('known-folder', 'a', '')
  entries.get('known-folder').local.utils = { markPath: root }
  const cli = await open()
  add('folder-only', 'b', '')
  entries.get('folder-only').local.utils = { markPath: root }
  add('uninstalled', 'c', join(root, 'missing.exe'))
  entries.get('uninstalled').local.utils = { markPath: root }
  const pending = (await cli('review', 'pending')).data
  assert.deepEqual(
    pending.items.map((item) => item.id),
    ['folder-only']
  )
  const [{ id, token }] = pending.items
  assert.equal((await cli('games', '--id', id)).data.games[0].installed, true)
  assert.equal(
    (await cli('art', 'frame', '--id', id, '--token', token, '--y', '17', '--apply')).data.changed,
    1
  )
  assert.equal(
    (await cli('review', 'done', '--id', id, '--token', token, '--apply')).data.changed,
    1
  )
  entries.get(id).local.path.gamePath = root
  assert.equal((await cli('review', 'pending')).data.count, 0)
})

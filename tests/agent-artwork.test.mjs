import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { tmpdir } from 'node:os'
import sharp from 'sharp'
import { runCli } from '../src/main/features/cli/commands.ts'

/* eslint-disable @typescript-eslint/explicit-function-return-type -- JavaScript fixture helpers. */
async function fixture(t) {
  const root = await mkdtemp(path.join(tmpdir(), 'vnite-art-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const files = new Map()
  const writes = []
  const game = { _id: 'one', _rev: '1-a', metadata: { name: '同名游戏' }, _attachments: {} }
  const rows = [
    { game, local: { path: { gamePath: root } } },
    { game: { ...game, _id: 'history' } }
  ]
  const store = {
    read: async (id, kind) => {
      assert.equal(id, 'one')
      const file = files.get(kind)
      if (!file) throw Error('missing data')
      return file
    },
    write: async (id, kind, image, revision) => {
      assert.equal(id, 'one')
      if (revision !== game._rev) return false
      writes.push(kind)
      files.set(kind, image)
      game._attachments['images/' + kind + '.webp'] = { length: image.length }
      game._rev = String(writes.length + 1) + '-rev'
      return true
    }
  }
  const library = {
    games: async () => rows,
    artwork: async (request, games) => {
      const { runArtwork } = await import('../src/main/features/cli/artwork.ts')
      return runArtwork(request, games, store)
    }
  }
  const image = async (width, height) =>
    sharp({ create: { width, height, channels: 3, background: '#887766' } })
      .webp()
      .toBuffer()
  const add = (kind, data) => {
    game._attachments['images/' + kind + '.webp'] = { length: data.length }
    files.set(kind, data)
  }
  const file = async (name, data) => {
    const src = path.join(root, name)
    await writeFile(src, data)
    return src
  }
  return {
    add,
    image,
    file,
    writes,
    store,
    game,
    files,
    run: (...args) => runCli(['art', ...args], library)
  }
}

test('art audit checks actual slots and dimensions, ignoring fallback art and historical entries', async (t) => {
  const { add, run, writes, image } = await fixture(t)
  add('cover', await image(1600, 2400))
  add('background', await image(1280, 720))
  add('wideCover', await image(920, 420))
  const audit = await run('audit')
  assert.equal(audit.ok, true)
  assert.equal(audit.data.checked, 3)
  assert.equal(audit.data.attention, 2)
  assert.deepEqual(
    audit.data.items.map((x) => [x.kind, x.status, x.width, x.height]),
    [
      ['cover', 'present', 1600, 2400],
      ['background', 'present', 1280, 720],
      ['logo', 'missing', undefined, undefined]
    ]
  )
  const issues = await run('audit', '--issues')
  assert.deepEqual(
    issues.data.items.map((x) => x.kind),
    ['background', 'logo']
  )
  assert.equal(issues.data.items[0].belowTarget, true)
  assert.equal((await run('audit', '--kind', 'cover', '--issues')).data.items.length, 0)
  assert.equal((await run('audit', '--id', 'history')).error.code, 'NOT_INSTALLED')
  assert.equal((await run('audit', '--id', 'other')).error.code, 'NOT_FOUND')
  assert.equal((await run('audit', '--apply')).error.code, 'USAGE')
  assert.equal((await run('audit', '--kind', '../memories')).error.code, 'USAGE')
  assert.deepEqual(writes, [])
})

test('art preview serves only the chosen stored image, in memory and without enlargement', async (t) => {
  const { run, image, add, writes } = await fixture(t)
  add('background', await image(1920, 1080))
  add('cover', await image(240, 320))
  for (const [kind, w, h] of [
    ['background', 768, 432],
    ['cover', 240, 320]
  ]) {
    const result = await run('preview', '--id', 'one', '--kind', kind)
    assert.equal(result.ok, true)
    const preview = result.data
    const bytes = Buffer.from(preview.base64, 'base64')
    const actual = await sharp(bytes).metadata()
    assert.deepEqual([actual.format, actual.width, actual.height], ['webp', w, h])
    assert.deepEqual(
      [preview.kind, preview.width, preview.height, preview.mime],
      [kind, w, h, 'image/webp']
    )
  }
  const preview = ['preview', '--id', 'one', '--kind', 'logo']
  assert.equal((await run(...preview)).error.code, 'NOT_FOUND')
  add('logo', Buffer.from('invalid'))
  assert.equal((await run(...preview)).error.code, 'INVALID_IMAGE')
  assert.equal((await run('audit', '--kind', 'logo')).data.items[0].status, 'unreadable')
  for (const args of [
    ['preview'],
    ['preview', '--id', 'one'],
    ['preview', '--kind', 'cover'],
    [...preview, '--apply']
  ]) {
    assert.equal((await run(...args)).error.code, 'USAGE')
  }
  assert.deepEqual(writes, [])
})

test('art set requires a specific installed game, protects current art and never recompresses WebP', async (t) => {
  const { run, image, add, writes, files, file } = await fixture(t)
  const next = await image(640, 960)
  const name = await file('星 & 云 恋曲.webp', next)
  const command = ['set', '--id', 'one', '--kind', 'cover', '--file', name]
  for (const args of [
    command.slice(0, 3),
    [...command, '--apply', '--dry-run'],
    ['set', '--kind', 'cover', '--file', name, '--apply'],
    [...command, '--kind', 'background']
  ]) {
    assert.equal((await run(...args)).error.code, 'USAGE')
  }
  const plan = await run(...command)
  assert.equal(plan.ok, true)
  assert.equal(plan.data.status, 'would-set')
  assert.equal(plan.data.current.status, 'missing')
  assert.equal(plan.data.candidate.width, 640)
  assert.deepEqual(writes, [])
  assert.equal((await run(...command, '--apply')).data.changed, 1)
  assert.deepEqual(files.get('cover'), next)
  assert.equal((await run(...command, '--apply')).data.status, 'unchanged')
  add('cover', await image(920, 1380))
  const conflict = await run(...command, '--apply')
  assert.equal(conflict.error.code, 'CONFLICT')
  assert.equal(conflict.data.current.height, 1380)
  assert.equal((await run(...command, '--replace')).data.status, 'would-set')
  assert.deepEqual(writes, ['cover'])
  assert.equal((await run(...command, '--replace', '--apply')).data.changed, 1)
  assert.deepEqual(writes, ['cover', 'cover'])
})

test('art set validates content, rejects non-local paths and only accepts transparent logos', async (t) => {
  const { run, writes, file, files } = await fixture(t)
  const cmd = ['set', '--id', 'one', '--kind', 'logo', '--apply', '--file']
  const opaque = await sharp({
    create: { width: 240, height: 105, channels: 4, background: '#eeeeee' }
  })
    .png()
    .toBuffer()
  const empty = await sharp({
    create: { width: 240, height: 105, channels: 4, background: '#00000000' }
  })
    .png()
    .toBuffer()
  const logo = await sharp(empty)
    .composite([{ input: opaque, left: 0, top: 0, blend: 'over' }])
    .extend({ top: 10, bottom: 10, left: 10, right: 10, background: '#00000000' })
    .png()
    .toBuffer()
  for (const input of [
    'logo.png',
    'https://example.invalid/x.png',
    '\\\\server\\music\\logo.png',
    await file('fake.png', '<svg></svg>'),
    await file('cut.png', logo.subarray(0, 63)),
    await file('blank.png', empty),
    await file('opaque.png', opaque)
  ]) {
    assert.equal((await run(...cmd, input)).error.code, 'INVALID_FILE')
  }
  assert.deepEqual(writes, [])
  const local = await file('标题.png', logo)
  const result = await run(...cmd, local)
  assert.equal(result.ok, true)
  assert.deepEqual(writes, ['logo'])
  const stored = await sharp(files.get('logo')).metadata()
  assert.equal(stored.format, 'webp')
  assert.equal(stored.hasAlpha, true)
  assert.equal((await run(...cmd, local)).data.changed, 0)
})

test('a missing revision or competing edit blocks an artwork write', async (t) => {
  const { run, game, image, file, store, writes } = await fixture(t)
  const next = await file('source.webp', await image(1050, 600))
  const args = ['set', '--id', 'one', '--kind', 'background', '--file', next, '--apply']
  delete game._rev
  assert.equal((await run(...args)).error.code, 'CONFLICT')
  game._rev = '2-b'
  store.write = async (_id, _kind, _data, rev) => {
    assert.equal(rev, '2-b')
    return false
  }
  assert.equal((await run(...args)).error.code, 'CONFLICT')
  assert.deepEqual(writes, [])
})

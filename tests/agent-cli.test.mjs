import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdtemp, rm, writeFile, mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { promisify } from 'node:util'

const run = promisify(execFile)
const exe = path.resolve('native/dist/vnite-cli.exe')

test(
  'the packaged CLI describes its commands offline and never starts Vnite for a query',
  {
    skip: process.platform !== 'win32'
  },
  async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'vnite-cli-'))
    const options = {
      env: { ...process.env, LOCALAPPDATA: root },
      windowsHide: true,
      timeout: 5000
    }
    try {
      const { stdout, stderr } = await run(exe, ['--help'], options)
      assert.equal(stderr, '')
      const help = JSON.parse(stdout)
      assert.equal(help.version, 1)
      assert.equal(help.ok, true)
      assert.ok(help.data.commands.some((line) => line.startsWith('scan ')))
      assert.ok(help.data.commands.some((line) => line.startsWith('bgm fill')))
      for (const name of [
        'art audit',
        'art preview',
        'art set',
        'art frame',
        'review pending',
        'review done'
      ]) {
        assert.ok(
          help.data.commands.some((line) => line.startsWith(name)),
          name
        )
      }
      for (const name of ['review done', 'art frame', 'art set'])
        assert.ok(
          help.data.commands.some((line) => line.startsWith(name) && line.includes('--token')),
          name
        )
      await assert.rejects(run(exe, ['games'], options), (failure) => {
        assert.equal(failure.code, 3)
        assert.equal(JSON.parse(failure.stdout).error.code, 'NOT_RUNNING')
        return true
      })
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  }
)

test(
  'a local CLI session preserves Unicode arguments, returns JSON and refuses other sessions',
  {
    skip: process.platform !== 'win32'
  },
  async () => {
    const { listenCli } = await import('../src/main/features/cli/transport.ts')
    const root = await mkdtemp(path.join(tmpdir(), 'vnite-cli-'))
    const options = {
      env: { ...process.env, LOCALAPPDATA: root },
      windowsHide: true,
      timeout: 5000
    }
    const calls = []
    const close = await listenCli(root, async (args) => {
      calls.push(args)
      return { ok: true, data: { count: 1 } }
    })
    try {
      const args = ['games', '--query', '白色 相簿 ２ & (昼)']
      const { stdout, stderr } = await run(exe, args, options)
      assert.equal(stderr, '')
      assert.deepEqual(JSON.parse(stdout), { version: 1, ok: true, data: { count: 1 } })
      assert.deepEqual(calls, [args])
      const { connect } = await import('node:net')
      await new Promise((resolve, reject) => {
        const other = connect('\\\\.\\pipe\\vnite-cli-v1-' + process.pid, () => {
          other.write('{"token":"wrong","args":["scan","--apply"]}\n')
        })
        other.on('data', reject).on('error', reject).on('close', resolve)
      })
      assert.equal(calls.length, 1)
    } finally {
      close()
      await rm(root, { recursive: true, force: true })
    }
  }
)

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- Per-test local library.
async function fixture(t) {
  const root = await mkdtemp(path.join(tmpdir(), 'vnite-曲目-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const rows = []
  for (const id of ['a', 'b', 'c', 'd', 'history']) {
    const dir = path.join(root, id)
    const gamePath = path.join(dir, 'Demo.exe')
    if (id !== 'history') {
      await mkdir(dir)
      await writeFile(gamePath, '')
    }
    rows.push({
      game: { _id: id, metadata: { name: '同名游戏', originalName: 'orig-' + id } },
      local: { _id: id, path: { gamePath }, utils: { markPath: dir } }
    })
  }
  return { root, rows, games: async () => rows }
}

test('games reports missing or broken local bindings, without treating history or URLs as missing', async (t) => {
  const { runCli } = await import('../src/main/features/cli/commands.ts')
  const api = await fixture(t)
  const file = path.join(api.root, '曲 目.ogg')
  await writeFile(file, 'present')
  api.rows[1].local.path.bgmAudio = path.join(api.root, 'gone.ogg')
  api.rows[2].local.path.bgmAudio = file
  api.rows[3].local.path.bgmAudio = 'https://example.invalid/track?private=never-return'
  const reply = await runCli(['games'], api)
  assert.equal(reply.ok, true)
  assert.deepEqual(
    reply.data.games.map((g) => g.bgm.status),
    ['missing', 'broken', 'present', 'remote', 'missing']
  )
  assert.doesNotMatch(JSON.stringify(reply), /never-return/)
  const missing = await runCli(['games', '--missing-bgm'], api)
  assert.deepEqual(
    missing.data.games.map((g) => g.id),
    ['a', 'b']
  )
  assert.equal((await runCli(['games', '--id', 'c'], api)).data.games[0].bgm.path, file)
  assert.equal((await runCli(['games', '--id', 'absent'], api)).error.code, 'NOT_FOUND')
})

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- A short, silent PCM test fixture.
async function silentWav(file) {
  const wav = Buffer.alloc(1644)
  wav.write('RIFF')
  wav.writeUInt32LE(wav.length - 8, 4)
  wav.write('WAVEfmt ', 8)
  wav.writeUInt32LE(16, 16)
  wav.writeUInt16LE(1, 20)
  wav.writeUInt16LE(1, 22)
  wav.writeUInt32LE(8000, 24)
  wav.writeUInt32LE(16000, 28)
  wav.writeUInt16LE(2, 32)
  wav.writeUInt16LE(16, 34)
  wav.write('data', 36)
  wav.writeUInt32LE(wav.length - 44, 40)
  await writeFile(file, wav)
  return file
}

test('manual BGM updates use exact IDs, verify local audio and require explicit replacement', async (t) => {
  const { runCli } = await import('../src/main/features/cli/commands.ts')
  const api = await fixture(t)
  const song = await silentWav(path.join(api.root, '昼 & 夜.wav'))
  const other = await silentWav(path.join(api.root, '另一首.wav'))
  const invalid = path.join(api.root, 'not-a-song.mp3')
  await writeFile(invalid, 'invalid')
  const command = ['bgm', 'set', '--id', 'a', '--file']
  const changed = []
  api.bind = async (doc, file) => {
    changed.push(doc._id)
    doc.path.bgmAudio = file
    return true
  }
  for (const bad of [
    invalid,
    '../missing.mp3',
    'https://example.invalid/bgm.ogg',
    '\\\\server\\music\\bgm.flac',
    api.root
  ]) {
    assert.equal((await runCli([...command, bad, '--apply'], api)).error.code, 'INVALID_FILE')
  }
  assert.equal((await runCli(['bgm', 'set', '--file', song, '--apply'], api)).error.code, 'USAGE')
  assert.equal((await runCli([...command, song], api)).data.changed, 0)
  assert.deepEqual(changed, [])
  assert.equal((await runCli([...command, song, '--apply'], api)).data.changed, 1)
  assert.equal((await runCli([...command, song, '--apply'], api)).data.changed, 0)
  assert.equal((await runCli([...command, other, '--apply'], api)).error.code, 'CONFLICT')
  assert.deepEqual(changed, ['a'])
  assert.equal((await runCli([...command, other, '--apply', '--replace'], api)).data.changed, 1)
  const read = await runCli(['games', '--id', 'a'], api)
  assert.equal(read.data.games[0].bgm.path, other)
  api.bind = async () => false
  assert.equal(
    (await runCli([...command, song, '--apply', '--replace'], api)).error.code,
    'CONFLICT'
  )
  assert.deepEqual(changed, ['a', 'a'])
})

test('fill checks only each marked game folder, skips ambiguous tracks and never replaces a broken binding', async (t) => {
  const { runCli } = await import('../src/main/features/cli/commands.ts')
  const { localThemes } = await import('../src/main/features/adder/services/localTheme.ts')
  const api = await fixture(t)
  api.localThemes = localThemes
  const calls = []
  api.bind = async (doc, file) => {
    calls.push(doc._id)
    doc.path.bgmAudio = file
    return true
  }
  await silentWav(path.join(api.root, 'a', 'BGM.wav'))
  await silentWav(path.join(api.root, 'b', 'BGM.wav'))
  await writeFile(path.join(api.root, 'b', 'BGM.ogg'), '')
  await silentWav(path.join(api.root, 'c', 'BGM.wav'))
  api.rows[2].local.path.bgmAudio = path.join(api.root, 'c', 'lost.mp3')
  await silentWav(path.join(api.root, 'd', 'instrumental.wav'))
  const preview = await runCli(['bgm', 'fill'], api)
  assert.deepEqual(
    preview.data.items.map((item) => item.status),
    ['would-set', 'ambiguous', 'protected', 'no-match']
  )
  assert.deepEqual(calls, [])
  assert.equal((await runCli(['bgm', 'fill', '--replace', '--apply'], api)).error.code, 'USAGE')
  const applied = await runCli(['bgm', 'fill', '--apply'], api)
  assert.equal(applied.data.changed, 1)
  assert.equal((await runCli(['bgm', 'fill', '--apply'], api)).data.changed, 0)
  assert.deepEqual(calls, ['a'])
  assert.equal((await runCli(['games', '--id', 'c'], api)).data.games[0].bgm.status, 'broken')
  const single = await runCli(['bgm', 'fill', '--id', 'b'], api)
  assert.equal(single.data.items[0].candidates.length, 2)
  const miss = await runCli(['bgm', 'fill', '--id', 'absent', '--apply'], api)
  assert.equal(miss.error.code, 'NOT_FOUND')
})

test('a chosen history entry or unreadable folder must not look like a successful fill', async (t) => {
  const { runCli } = await import('../src/main/features/cli/commands.ts')
  const { localThemes, findLocalTheme } = await import(
    '../src/main/features/adder/services/localTheme.ts'
  )
  const api = await fixture(t)
  api.localThemes = localThemes
  api.bind = () => assert.fail('cannot bind on failure')
  const history = await runCli(['bgm', 'fill', '--id', 'history', '--apply'], api)
  assert.equal(history.error?.code, 'NOT_INSTALLED')
  const dir = path.join(api.root, 'unavailable')
  api.rows[0].local.utils.markPath = dir
  const result = await runCli(['bgm', 'fill', '--id', 'a'], api)
  assert.equal(result.error?.code, 'PARTIAL')
  assert.equal(result.data.items[0].status, 'error')
  assert.equal(result.data.changed, 0)
  assert.equal(await findLocalTheme(dir), undefined)
})

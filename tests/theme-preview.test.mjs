import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { findLocalTheme } from '../src/main/features/adder/services/localTheme.ts'
import { themeSource } from '../src/renderer/src/components/BigPicture/themeSource.ts'

test('theme playback accepts local music and secure preview links only', () => {
  assert.equal(
    themeSource('D:\\游戏 #1\\OP 100%.mp3'),
    'file:///D:/%E6%B8%B8%E6%88%8F%20%231/OP%20100%25.mp3'
  )
  assert.equal(themeSource('/music/OP.ogg'), 'file:///music/OP.ogg')
  assert.equal(themeSource('/music/OP.ogg', { localOnly: true }), 'file:///music/OP.ogg')
  assert.equal(themeSource('https://example.org/sample', { localOnly: true }), undefined)
  assert.equal(themeSource('https://example.org/sample?a=1'), 'https://example.org/sample?a=1')
  for (const invalid of [
    'http://example.org/sample',
    'file:///private.mp3',
    '//server/share/song.mp3',
    '\\\\server\\track.mp3',
    'https://user:pass@example.org/',
    'javascript:alert(1)',
    'D:\\bin.exe',
    './song.wav',
    undefined
  ])
    assert.equal(themeSource(invalid), undefined)
})
test('import binds only a single explicit BGM file in the game directory', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'vnite-theme-'))
  try {
    for (const name of [
      'OP.FLAC',
      'theme.ogg',
      'instrumental.ogg',
      'op_instrumental.mp3',
      'bgm.txt'
    ])
      await writeFile(path.join(dir, name), '')
    assert.equal(await findLocalTheme(dir), undefined)
    await writeFile(path.join(dir, 'BGM.flac'), '')
    assert.equal(await findLocalTheme(dir), path.join(dir, 'BGM.flac'))
    assert.equal(await findLocalTheme(), undefined)
    assert.equal(await findLocalTheme('relative'), undefined)
    await writeFile(path.join(dir, 'bgm.MP3'), '')
    assert.equal(await findLocalTheme(dir), undefined)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

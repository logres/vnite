import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import sharp from 'sharp'
import { artworkVariant } from '../src/main/features/system/services/artworkCache.ts'

test('artwork cache coalesces concurrent reads, separates sizes and refreshes changed attachments', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'vnite-art-'))
  try {
    const image = await sharp({
      create: { width: 2100, height: 1200, channels: 3, background: '#e8bac4' }
    })
      .png()
      .toBuffer()
    let reads = 0
    const load = test.mock.fn(async () => {
      reads++
      return image
    })
    const [a, b] = await Promise.all([
      artworkVariant(root, 'one', 'tile', load),
      artworkVariant(root, 'one', 'tile', load)
    ])
    assert.equal(reads, 1)
    assert.deepEqual(a, b)
    assert.equal((await sharp(a).metadata()).width, 480)
    assert.deepEqual(await artworkVariant(root, 'one', 'tile', load), a)
    assert.equal(reads, 1)
    const big = await artworkVariant(root, 'one', 'preview', load)
    assert.equal((await sharp(big).metadata()).width, 1440)
    await artworkVariant(root, 'two', 'tile', load)
    assert.equal(reads, 3)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

import assert from 'node:assert/strict'
import test from 'node:test'
import { paintThumbnail } from '../src/renderer/src/components/BigPicture/thumbnails.ts'

test('leaving a grid releases decode slots even if the browser still has UHD work queued', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const previousImage = globalThis.Image
  const previousBitmap = globalThis.createImageBitmap
  const requested = []
  t.after(() => {
    globalThis.Image = previousImage
    globalThis.createImageBitmap = previousBitmap
    t.mock.timers.tick(31000)
  })
  const bitmap = { close: t.mock.fn() }
  const remove = t.mock.fn()
  const decode = t.mock.fn(() => new Promise(() => {}))
  globalThis.createImageBitmap = async () => bitmap
  globalThis.Image = class extends EventTarget {
    naturalWidth = 420
    naturalHeight = 600
    set src(url) {
      requested.push(url)
      if (url === 'shelf&bp=tile') queueMicrotask(() => this.dispatchEvent(new Event('load')))
    }
    removeAttribute = remove
    // Chromium can hold this promise until an unrelated full image has finished.
    decode = decode
  }
  const context = { clearRect: t.mock.fn(), drawImage: t.mock.fn() }
  const canvas = { getContext: () => context }
  const leaving = new AbortController()
  const pending = Array.from({ length: 8 }, (_, i) =>
    paintThumbnail('tile' + i, canvas, leaving.signal)
  )
  assert.equal(requested.length, 3)
  leaving.abort()
  const selected = paintThumbnail('shelf', canvas, new AbortController().signal)
  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(requested, ['tile0&bp=tile', 'tile1&bp=tile', 'tile2&bp=tile', 'shelf&bp=tile'])
  assert.deepEqual(await Promise.all(pending), Array(8).fill('cancelled'))
  assert.equal(await selected, 'ready')
  assert.equal(context.drawImage.mock.callCount(), 1)
  assert.equal(decode.mock.callCount(), 0)
  assert.equal(remove.mock.callCount(), 4)
  assert.equal(await paintThumbnail('shelf', canvas, new AbortController().signal), 'ready')
  assert.equal(requested.length, 4)
  t.mock.timers.tick(31000)
  assert.equal(bitmap.close.mock.callCount(), 1)
})

test('a bad tile retries its own original once, caches that result, and still reports missing files', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const prior = globalThis.Image,
    bitmap = globalThis.createImageBitmap
  t.after(() => {
    t.mock.timers.tick(31000)
    globalThis.Image = prior
    globalThis.createImageBitmap = bitmap
  })
  const loaded = []
  globalThis.Image = class extends EventTarget {
    naturalWidth = 1400
    naturalHeight = 2000
    set src(url) {
      loaded.push(url)
      queueMicrotask(() => this.dispatchEvent(new Event(url === 'image' ? 'load' : 'error')))
    }
    removeAttribute = t.mock.fn()
  }
  globalThis.createImageBitmap = async () => ({ close: t.mock.fn() })
  const canvas = { getContext: () => ({ clearRect: t.mock.fn(), drawImage: t.mock.fn() }) }
  const { signal } = new AbortController()
  assert.equal(await paintThumbnail('image', canvas, signal), 'ready')
  assert.equal(await paintThumbnail('image', canvas, signal), 'ready')
  assert.equal(await paintThumbnail('absent', canvas, signal), 'missing')
  assert.deepEqual(loaded, ['image&bp=tile', 'image', 'absent&bp=tile', 'absent'])
})

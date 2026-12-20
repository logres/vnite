import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createMenuMusic } from '../src/renderer/src/components/BigPicture/menuMusic.ts'

test('menu loop survives fast passes, yields to previews and stops on suspension', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'] })
  t.mock.method(performance, 'now', () => Date.now())
  const tracks = []
  class FakeAudio {
    paused = true
    duration = 35
    loop = false
    volume = 1
    constructor() {
      tracks.push(this)
    }
    play = t.mock.fn(async () => {
      this.paused = false
    })
    pause = t.mock.fn(() => {
      this.paused = true
    })
    removeAttribute = t.mock.fn(() => {
      this.src = ''
    })
    load = t.mock.fn()
  }
  const win = Object.getOwnPropertyDescriptor(globalThis, 'window')
  const audio = Object.getOwnPropertyDescriptor(globalThis, 'Audio')
  Object.defineProperty(globalThis, 'window', { value: globalThis, configurable: true })
  Object.defineProperty(globalThis, 'Audio', { value: FakeAudio, configurable: true })
  t.after(() => {
    if (win) Object.defineProperty(globalThis, 'window', win)
    else delete globalThis.window
    if (audio) Object.defineProperty(globalThis, 'Audio', audio)
    else delete globalThis.Audio
  })
  const report = t.mock.fn()
  const player = createMenuMusic('menu.ogg', report)
  const advance = t.mock.fn(async (ms) => {
    t.mock.timers.tick(ms)
    await Promise.resolve()
    await Promise.resolve()
  })
  player.setSelection(true)
  await advance(400)
  const [menu] = tracks
  assert(menu.loop)
  await advance(800)
  assert.ok(Math.abs(menu.volume - 0.065) < 1e-6)
  await advance(800)
  assert.equal(menu.volume, 0.13)
  menu.currentTime = 12
  player.setSelection(true)
  player.setSelection(true, 'skip.mp3')
  await advance(500)
  player.setSelection(true)
  await advance(1700)
  assert.equal(tracks.length, 1)
  assert.equal(menu.currentTime, 12)
  player.setSelection(true, 'song.ogg')
  await advance(1600)
  await advance(1100)
  assert(menu.paused)
  assert(!tracks[1].paused)
  assert.equal(tracks[1].volume, 0.18)
  tracks[1].onended()
  await advance(20)
  assert(!menu.paused)
  assert.equal(menu.currentTime, 12)
  player.setSelection(true, 'missing.ogg')
  await advance(1600)
  tracks[2].onerror()
  await advance(0)
  await advance(1600)
  assert.equal(menu.volume, 0.13)
  assert.equal(tracks.length, 3)
  player.leave()
  await advance(80)
  assert(menu.volume > 0 && menu.volume < 0.13)
  assert(!menu.paused)
  await advance(100)
  assert(menu.paused && !menu.src)
  player.setSelection(true, 'cancel.mp3')
  player.stop()
  await advance(5000)
  assert(tracks.every((a) => a.paused && !a.src))
  assert.equal(tracks.length, 3)
})

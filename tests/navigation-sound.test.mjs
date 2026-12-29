import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { setImmediate } from 'node:timers/promises'
import { navigate, switchShelf } from '../src/renderer/src/components/BigPicture/navigation.ts'
import {
  createNavigationAudio,
  navigationCue,
  nextLevel,
  soundLevel
} from '../src/renderer/src/components/BigPicture/navigationSound.ts'

test('the old mute is respected once, then music and navigation levels are independent', () => {
  assert.equal(soundLevel(null, true), 'off')
  assert.equal(soundLevel(null, false), 'soft')
  assert.equal(soundLevel('invalid', true), 'off')
  for (const muted of [false, true]) {
    for (const level of ['off', 'soft', 'normal']) assert.equal(soundLevel(level, muted), level)
  }
  assert.equal(nextLevel('off'), 'soft')
  assert.equal(nextLevel('soft'), 'normal')
  assert.equal(nextLevel('normal'), 'off')
})

test('feedback follows a change of selection or view, including groups sharing a tile', () => {
  const all = { key: 'all', ids: ['a', 'b', 'c', 'd', 'e', 'f'] }
  const one = { key: 'recent', ids: ['a'] }
  const shelves = [all, one]
  const home = { id: 'a' }
  const grid = navigate(home, shelves, 'up')
  const recent = navigate(grid, shelves, 'next')
  // eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- Plain JavaScript test helper.
  const cue = (before, action) => navigationCue(before, navigate(before, shelves, action), action)
  assert.equal(cue(home, 'down'), undefined)
  assert.equal(cue(home, 'right'), 'move')
  assert.equal(cue(home, 'previous'), 'section')
  assert.equal(cue(home, 'library'), 'section')
  assert.equal(cue(grid, 'right'), 'move')
  assert.equal(cue(grid, 'down'), 'move')
  assert.equal(cue(grid, 'next'), 'section')
  assert.equal(cue(recent, 'right'), undefined)
  assert.equal(cue(recent, 'down'), undefined)
  assert.equal(cue(recent, 'back'), 'back')
  assert.equal(cue(recent, 'confirm'), 'confirm')
  assert.equal(navigationCue(home, switchShelf(home, shelves, 'next'), 'next'), 'section')
  assert.equal(navigationCue(home, switchShelf(home, [all], 'next'), 'next'), undefined)
  assert.equal(navigationCue(grid, { ...grid, id: 'f' }, 'page'), 'section')
  assert.equal(navigationCue({ id: '' }, home, 'right'), undefined)
})

test('stereo navigation clips retain a mono centre and end in silence', () => {
  const bank = readFileSync(new URL('../src/renderer/assets/navigation.wav', import.meta.url))
  assert.equal(bank.toString('ascii', 0, 4), 'RIFF')
  assert.equal(bank.toString('ascii', 8, 12), 'WAVE')
  assert.equal(bank.readUInt16LE(20), 1)
  assert.equal(bank.readUInt16LE(22), 2)
  assert.equal(bank.readUInt32LE(24), 24000)
  assert.equal(bank.readUInt16LE(34), 16)
  const pcm = bank.subarray(44)
  const bytesPerMs = 24 * 2 * 2
  assert.equal(pcm.length, 3000 * bytesPerMs)
  let start = 0
  for (const end of [160, 400, 720, 1000, 1680, 2550, 3000]) {
    const samples = pcm.subarray(start * bytesPerMs, end * bytesPerMs)
    let peak = 0
    let mid = 0
    let side = 0
    for (let i = 0; i < samples.length; i += 4) {
      const left = samples.readInt16LE(i)
      const right = samples.readInt16LE(i + 2)
      peak = Math.max(peak, Math.abs(left), Math.abs(right))
      mid += (left + right) ** 2
      side += (left - right) ** 2
    }
    assert.ok(side > 0 && mid > side)
    assert.ok(peak > 5000 && peak < 15000)
    assert.ok(samples.subarray(-5 * bytesPerMs).every((x) => x === 0))
    start = end
  }
})

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- Node runs this fixture as plain JavaScript.
function audioDevice(t) {
  let time = 0
  const starts = []
  const fades = []
  const media = []
  const outputs = []
  t.mock.method(performance, 'now', () => time)
  const fetch = t.mock.method(globalThis, 'fetch', async () => ({
    arrayBuffer: async () => new ArrayBuffer(16)
  }))
  class Preview {
    constructor() {
      media.push(this)
    }
    load = t.mock.fn()
    removeAttribute = t.mock.fn(() => {
      this.src = ''
    })
  }
  class Context {
    state = 'running'
    currentTime = 0
    close = t.mock.fn(async () => {})
    decodeAudioData = t.mock.fn(async () => ({}))
    constructor() {
      outputs.push(this)
    }
    createGain = t.mock.fn(() => ({
      gain: { setTargetAtTime: (...args) => fades.push(args) },
      connect: t.mock.fn(),
      disconnect: t.mock.fn()
    }))
    createBufferSource = t.mock.fn(() => {
      let gain
      return {
        connect(node) {
          return (gain = node)
        },
        disconnect: t.mock.fn(),
        start(_, at, length) {
          starts.push({ at, length, gain: gain.gain.value })
        }
      }
    })
  }
  for (const [name, value] of Object.entries({ Audio: Preview, AudioContext: Context })) {
    const saved = Object.getOwnPropertyDescriptor(globalThis, name)
    Object.defineProperty(globalThis, name, { configurable: true, value })
    t.after(() => {
      if (saved) Object.defineProperty(globalThis, name, saved)
      else delete globalThis[name]
    })
  }
  return { starts, fades, fetch, media, outputs, advance: (ms) => (time += ms) }
}

test('opening never synchronously opens an audio device or replays moves made before decode', async (t) => {
  const { media, outputs, starts, fetch } = audioDevice(t)
  const audio = createNavigationAudio('bank.wav')
  assert.equal(outputs.length, 0)
  assert.equal(media[0].preload, 'auto')
  assert.equal(media[0].src, 'bank.wav')
  audio.play('move', 'soft')
  media[0].oncanplay()
  await setImmediate()
  assert.equal(fetch.mock.callCount(), 1)
  assert.equal(outputs.length, 1)
  assert.equal(media[0].src, '')
  assert.equal(starts.length, 0)
  audio.play('move', 'off')
  assert.equal(starts.length, 0)
  audio.close()
  audio.close()
  audio.play('move', 'soft')
  await setImmediate()
  assert.equal(outputs[0].close.mock.callCount(), 1)
  assert.equal(starts.length, 0)
})

test('closing before canplay or during a fetch cannot open an output later', async (t) => {
  const { media, outputs } = audioDevice(t)
  const first = createNavigationAudio('bank.wav')
  first.close()
  assert.equal(media[0].oncanplay, null)
  assert.equal(media[0].src, '')
  const second = createNavigationAudio('bank.wav')
  media[1].oncanplay()
  second.close()
  await setImmediate()
  assert.equal(outputs.length, 0)
})

test('quick repeats quiet down, very fast bursts thin out and confirmation still cuts through', async (t) => {
  const { media, starts, fades, advance } = audioDevice(t)
  const audio = createNavigationAudio('bank.wav')
  media[0].oncanplay()
  await setImmediate()
  audio.play('move', 'soft')
  advance(32)
  audio.play('move', 'soft')
  advance(78)
  audio.play('move', 'soft')
  advance(10)
  audio.play('confirm', 'soft')
  audio.play('back', 'soft')
  advance(390)
  audio.play('hover', 'soft')
  advance(235)
  audio.play('section', 'normal')
  assert.deepEqual(
    starts.map((s) => [s.at, s.length]),
    [
      [0, 0.16],
      [0, 0.16],
      [0.4, 0.32],
      [0.72, 0.28],
      [0, 0.16],
      [0.16, 0.24]
    ]
  )
  assert.equal(starts[1].gain, starts[0].gain * 0.58)
  assert.ok(starts[4].gain < starts[0].gain)
  assert.ok(starts[5].gain > starts[0].gain)
  assert.equal(fades.length, starts.length - 1)
  audio.close()
})

test('a delayed resume never plays stale input or a sound after blur', async (t) => {
  const { media, outputs, starts, advance } = audioDevice(t)
  const audio = createNavigationAudio('bank.wav')
  media[0].oncanplay()
  await setImmediate()
  outputs[0].state = 'suspended'
  outputs[0].resume = async () => {}
  audio.play('move', 'soft')
  advance(300)
  await setImmediate()
  audio.play('confirm', 'soft')
  audio.close()
  await setImmediate()
  assert.deepEqual(starts, [])
})

test('a level change plays one sample at the new volume once ready', async (t) => {
  const { media, starts } = audioDevice(t)
  const audio = createNavigationAudio('bank.wav')
  audio.play('level', 'soft')
  audio.play('level', 'normal')
  media[0].oncanplay()
  await setImmediate()
  assert.deepEqual(starts, [{ at: 0, length: 0.16, gain: 0.2 }])
  audio.close()
})

test('entry is a single short-lived request and exit has its own sound', async (t) => {
  const { media, starts, advance } = audioDevice(t)
  const audio = createNavigationAudio('bank.wav')
  audio.play('enter', 'soft')
  advance(475)
  media[0].oncanplay()
  await setImmediate()
  audio.play('exit', 'soft')
  assert.deepEqual(
    starts.map((s) => [s.at, s.length]),
    [
      [1.68, 0.87],
      [2.55, 0.45]
    ]
  )
  audio.close()
})

test('a slow device, early navigation or a cancelled opening drops the welcome cue', async (t) => {
  const { media, starts, advance } = audioDevice(t)
  for (const [index, action] of ['late', 'move', 'exit'].entries()) {
    const audio = createNavigationAudio('bank.wav')
    audio.play('enter', 'normal')
    if (action === 'late') advance(660)
    else audio.play(action, 'normal')
    media[index].oncanplay()
    await setImmediate()
    assert.deepEqual(starts, [])
    audio.close()
  }
})

test('a launch can finish its short cue while all further input is already disconnected', async (t) => {
  const { media, outputs, starts, advance } = audioDevice(t)
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const audio = createNavigationAudio('bank.wav')
  media[0].oncanplay()
  await setImmediate()
  audio.play('launch', 'soft')
  advance(25)
  audio.close()
  audio.play('move', 'normal')
  assert.deepEqual(starts, [{ at: 1, length: 0.68, gain: 0.115 }])
  assert.equal(outputs[0].close.mock.callCount(), 0)
  t.mock.timers.tick(654)
  assert.equal(outputs[0].close.mock.callCount(), 0)
  t.mock.timers.tick(2)
  assert.equal(outputs[0].close.mock.callCount(), 1)
})

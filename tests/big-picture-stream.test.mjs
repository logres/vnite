/* eslint-disable @typescript-eslint/explicit-function-return-type -- Plain Node.js test fixtures */
import assert from 'node:assert/strict'
import test from 'node:test'
import { StreamSession, streamCommand } from '../src/main/features/system/services/streamSession.ts'

const begin = '--stream-big-picture'
const end = '--end-stream-big-picture'

test('only explicit local switches can control a stream', () => {
  const parse = (...args) => streamCommand(['Vnite.exe', ...args])
  assert.equal(parse(begin), true)
  assert.equal(parse('--hidden', end), false)
  for (const args of [
    [],
    ['--hidden'],
    ['--', end],
    [begin, end],
    [begin + '=true'],
    ['vnite://rungameid/' + begin],
    ['VNITE://rungameid/123', end]
  ])
    assert.equal(parse(...args), undefined)
})

function host(state) {
  const events = []
  const window = {
    isVisible: () => state === 'visible',
    isMinimized: () => state === 'minimized',
    isDestroyed: () => state === 'destroyed',
    focus: () => events.push('focus'),
    restore: () => {
      state = 'visible'
      events.push('restore')
    },
    show: () => {
      state = 'visible'
      events.push('show')
    },
    hide: () => {
      state = 'tray'
      events.push('hide')
    },
    minimize: () => {
      state = 'minimized'
      events.push('minimize')
    }
  }
  const session = new StreamSession()
  return {
    session,
    events,
    window,
    connect: () => session.ready(window, (enabled) => events.push(enabled ? 'start' : 'end')),
    state: () => state
  }
}

test('pending launch waits for the game library, early disconnect leaves it hidden', () => {
  const h = host('tray')
  h.session.request(true)
  assert.deepEqual(h.events, [])
  h.session.request(false)
  h.connect()
  assert.deepEqual(h.events, [])
  assert.equal(h.state(), 'tray')
})

test('cold stream enters once, even across repeated launch and teardown commands', () => {
  const h = host('tray')
  h.session.request(true)
  h.connect()
  h.session.request(true)
  assert.deepEqual(h.events, ['show', 'focus', 'start'])
  h.session.request(false)
  h.session.request(false)
  assert.equal(h.state(), 'visible')
  h.session.finished()
  assert.deepEqual(h.events, ['show', 'focus', 'start', 'end', 'hide'])
})

for (const state of ['visible', 'tray', 'minimized']) {
  test('stream returns to ' + state + ' without losing the original window state', () => {
    const h = host(state)
    h.connect()
    h.session.request(false)
    assert.deepEqual(h.events, [])
    for (let i = 0; i < 2; i++) {
      h.session.request(true)
      assert.equal(h.state(), 'visible')
      h.session.request(true)
      h.session.request(false)
      h.session.finished()
      assert.equal(h.state(), state)
    }
    assert.equal(h.events.filter((e) => e === 'start').length, 2)
    assert.equal(h.events.filter((e) => e === 'end').length, 2)
    assert.equal(h.events.filter((e) => e === 'focus').length, 2)
  })
}

test('a renderer remount can recover the requested mode without re-focusing the game', () => {
  const h = host('tray')
  h.connect()
  h.session.request(true)
  h.window.hide()
  h.connect()
  assert.deepEqual(h.events, ['show', 'focus', 'start', 'hide', 'start'])
  h.session.request(false)
  h.session.finished()
  assert.equal(h.state(), 'tray')
})

test('a late finished transition cannot hide a reconnected stream', () => {
  const h = host('tray')
  h.connect()
  h.session.request(true)
  h.session.request(false)
  assert.equal(h.session.isActive, false)
  h.session.request(true)
  assert.equal(h.session.isActive, true)
  h.session.finished()
  assert.equal(h.state(), 'visible')
  h.session.request(false)
  h.session.finished()
  assert.equal(h.state(), 'tray')
})

test('late cleanup cannot resurrect a closed window', () => {
  const h = host('destroyed')
  h.connect()
  h.session.request(true)
  h.session.request(false)
  assert.deepEqual(h.events, [])
})

test('disconnect cancels only outstanding launches from this stream, including a fast reconnect', () => {
  const stream = new StreamSession()
  assert.equal(stream.signal, undefined)
  stream.request(true)
  const first = stream.signal
  assert.ok(first && !first.aborted)
  stream.request(true)
  assert.equal(stream.signal, first)
  stream.request(false)
  assert.equal(first.aborted, true)
  assert.equal(stream.signal, undefined)
  stream.request(true)
  assert.notEqual(stream.signal, first)
  assert.equal(stream.signal.aborted, false)
  assert.equal(first.aborted, true)
})

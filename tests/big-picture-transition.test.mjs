import assert from 'node:assert/strict'
import test from 'node:test'
import {
  acceptsAction,
  frameAnchor,
  requestPhase,
  schedulePreview
} from '../src/renderer/src/components/BigPicture/transition.ts'
import { resolveFocus } from '../src/renderer/src/components/BigPicture/navigation.ts'

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- Plain JavaScript test fixture.
function idleWindow() {
  const timers = new Map()
  const jobs = new Map()
  let id = 0
  // eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- Plain JavaScript test helper.
  function run(queue) {
    for (const [key, callback] of queue) {
      queue.delete(key)
      callback()
    }
  }
  return {
    setTimeout(fn, delay) {
      assert.equal(delay, 750)
      timers.set(++id, fn)
      return id
    },
    clearTimeout: (key) => timers.delete(key),
    requestIdleCallback(fn) {
      jobs.set(++id, fn)
      return id
    },
    cancelIdleCallback: (key) => jobs.delete(key),
    settle: () => run(timers),
    idle: () => run(jobs)
  }
}

test('preparing a shelf requires both a settled selection and renderer idle time', () => {
  const host = idleWindow()
  let runs = 0
  schedulePreview(host, () => runs++)
  host.idle()
  host.settle()
  assert.equal(runs, 0)
  host.idle()
  host.idle()
  assert.equal(runs, 1)
})

test('a route change, early open or hidden window can cancel either preparation step', () => {
  const host = idleWindow()
  const runs = []
  const first = schedulePreview(host, () => runs.push('first'))
  first()
  const second = schedulePreview(host, () => runs.push('second'))
  host.settle()
  second()
  schedulePreview(host, () => runs.push('current'))
  host.settle()
  host.idle()
  assert.deepEqual(runs, ['current'])
})

test('the same point on the illustration stays under the window when fullscreen expands', () => {
  for (const [display, viewport, offset] of [
    [1707, 1406, 152],
    [1067, 906, 82],
    [2160, 1200, 0],
    [3840, 1440, 2400]
  ]) {
    const anchor = frameAnchor(display, viewport, offset)
    assert.ok(Math.abs(offset + (viewport - display) * anchor) < 0.01)
  }
})

test('framing clamps off-screen windows and handles already fullscreen or oversized windows', () => {
  assert.equal(frameAnchor(1920, 1200, -320), 0)
  assert.equal(frameAnchor(1920, 1200, 890), 1)
  assert.equal(frameAnchor(1920, 1920, 0), 0.5)
  assert.equal(frameAnchor(1920, 2000, -40), 0.5)
})

test('unfinished fades reverse from the current side of the native resize', () => {
  const entering = requestPhase('desktop', true)
  assert.equal(entering, 'covering')
  assert.equal(requestPhase(entering, false), 'revealing')
  assert.equal(requestPhase('revealing', true), 'covering')
  const leaving = requestPhase('open', false)
  assert.equal(leaving, 'hiding')
  assert.equal(requestPhase(leaving, true), 'open')
})

test('repeat open and close requests do not restart the current transition', () => {
  for (const phase of ['covering', 'open']) assert.equal(requestPhase(phase, true), phase)
  for (const phase of ['desktop', 'hiding', 'revealing'])
    assert.equal(requestPhase(phase, false), phase)
})

test('early directional input works without allowing blind launches or background changes', () => {
  for (const action of [
    'left',
    'right',
    'up',
    'down',
    'library',
    'previous',
    'next',
    'previousGroup',
    'nextGroup'
  ]) {
    assert.ok(acceptsAction('covering', action))
    assert.ok(!acceptsAction('hiding', action))
  }
  for (const action of ['confirm', 'back', 'escape', 'music', 'artwork']) {
    assert.ok(acceptsAction('open', action))
    for (const phase of ['desktop', 'covering', 'hiding', 'revealing'])
      assert.ok(!acceptsAction(phase, action))
  }
})

test('desktop game is selected only if visible and playable', () => {
  const shelves = [{ key: 'all', ids: ['first', 'active'] }]
  assert.equal(resolveFocus({ id: 'active' }, shelves).id, 'active')
  assert.equal(resolveFocus({ id: 'hidden' }, shelves).id, 'first')
  assert.equal(resolveFocus({ id: 'hidden' }, [{ key: 'all', ids: [] }]).id, '')
})

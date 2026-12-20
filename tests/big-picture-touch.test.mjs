import assert from 'node:assert/strict'
import test from 'node:test'
import { doubleTap, TouchStroke } from '../src/renderer/src/components/BigPicture/touch.ts'
import {
  navigate,
  pickCover,
  resolveFocus,
  shelfCovers,
  switchShelf
} from '../src/renderer/src/components/BigPicture/navigation.ts'

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- Node runs this fixture as plain JavaScript.
const finger = (x = 0, y = 0, identifier = 7) => ({ identifier, clientX: x, clientY: y })
const shelves = [
  { key: 'all', name: 'All', ids: ['a', 'b', 'c', 'd', 'e', 'f'] },
  { key: 'frequent', name: 'Top', ids: ['e', 'c'] },
  { key: 'collection/1', name: 'New', ids: ['b', 'a', 'c'] }
]

test('one gesture per release from phone to 4K, with a dead zone for diagonal motion', () => {
  for (const s of [320, 393, 720, 1080, 1206, 2160]) {
    // eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- Plain JavaScript fixture.
    const gesture = (x, y, ms = 220) =>
      new TouchStroke(finger(), 0, s).finish(finger(s * x, s * y), ms)
    assert.equal(gesture(0.01, -0.01), 'tap')
    assert.equal(gesture(-0.14, 0.03), 'right')
    assert.equal(gesture(0.52, -0.01), 'left')
    assert.equal(gesture(0.05, 0.25), 'previous')
    assert.equal(gesture(-0.01, -0.13), 'next')
    assert.equal(gesture(0.057, 0), undefined)
    assert.equal(gesture(0.18, 0.19), undefined)
    assert.equal(gesture(0, 0, 650), undefined)
  }
})

test('a return to the initial tile or a different contact cannot click Play', () => {
  const stroke = new TouchStroke(finger(), 0, 393)
  assert.equal(stroke.track(finger(-18, 2)).y, 0)
  assert.equal(stroke.finish(finger(), 180), undefined)
  assert.equal(new TouchStroke(finger(), 0, 393).finish(finger(0, 0, 8), 110), undefined)
})

test('two nearby taps on the same cover launch within one short interval', () => {
  const tap = { game: 'c', x: 525, y: 285, time: 125 }
  const second = { ...tap, x: 528, y: 282, time: 355 }
  assert.equal(doubleTap(tap, second, 393), true)
  assert.equal(doubleTap(undefined, second, 393), false)
  assert.equal(doubleTap(tap, { ...second, game: 'e' }, 393), false)
  assert.equal(doubleTap(tap, { ...second, time: 466 }, 393), false)
  assert.equal(doubleTap(tap, tap, 393), false)
  assert.equal(doubleTap(tap, { ...second, x: 566 }, 393), false)
  assert.equal(doubleTap(tap, { ...second, x: 566 }, 1640), true)
})

test('shelf picks keep every hit target in order until browsing resumes', () => {
  const { ids } = shelves[0]
  const before = shelfCovers(ids, 4)
  assert.deepEqual(before, ['e', 'f', 'a', 'b', 'c'])
  for (const id of before) {
    assert.deepEqual(shelfCovers(ids, ids.indexOf(id), before[0]), before)
  }
  assert.equal(shelfCovers(ids, 3, before[0])[0], 'd', 'a new order still includes the selection')
  assert.equal(shelfCovers(ids, 2, 'missing')[0], 'c')
  assert.equal(shelfCovers(ids, 2)[0], 'c')
  assert.deepEqual(shelfCovers([], 0, 'missing'), [])
  assert.deepEqual(shelfCovers(['a', 'b'], 1, 'a'), ['a', 'b'])
})

test('vertical swipes browse real shelves, horizontal moves and taps stay in the current one', () => {
  let position = switchShelf({ id: 'd' }, shelves, 'next')
  assert.equal(resolveFocus(position, shelves).shelf.key, 'frequent')
  assert.equal(position.library, undefined)
  assert.equal(position.id, 'e')
  position = navigate(position, shelves, 'right')
  assert.equal(position.id, 'c')
  assert.equal(navigate(position, shelves, 'right').id, 'e')
  position = switchShelf(position, shelves, 'next')
  assert.equal(position.id, 'c')
  position = pickCover(position, 'a')
  position = switchShelf(position, shelves, 'next')
  assert.equal(position.id, 'd')
  assert.equal(switchShelf(position, shelves, 'previous').id, 'a')
  assert.equal(switchShelf(position, shelves, 'next').id, 'c')
  const only = shelves.slice(0, 1)
  assert.deepEqual(switchShelf({ id: 'b' }, only, 'next'), { id: 'b' })
})

test('grid Back honors the original touch shelf and a tap commits the new shelf, without launching', () => {
  const home = switchShelf({ id: 'f' }, shelves, 'next')
  const grid = navigate(home, shelves, 'library')
  const changed = switchShelf(grid, shelves, 'next')
  assert.deepEqual(navigate(changed, shelves, 'back'), home)
  const picked = pickCover(changed, 'b')
  assert.equal(resolveFocus(picked, shelves).shelf.key, 'collection/1')
  assert.equal(picked.library, undefined)
  assert.equal(resolveFocus(picked, shelves.slice(0, 2)).shelf.key, 'all')
  assert.equal(resolveFocus(picked, [{ ...shelves[0], ids: [] }]).id, '')
})

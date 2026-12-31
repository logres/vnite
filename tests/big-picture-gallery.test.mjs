import assert from 'node:assert/strict'
import test from 'node:test'
import {
  galleryOrder,
  scheduleSlide,
  slideInterval
} from '../src/renderer/src/components/BigPicture/gallery.ts'

test('a slideshow stays on its shelf and skips private, hidden, removed or imageless games', () => {
  const meta = {
    a: {},
    explicit: { nsfw: true },
    b: {},
    hidden: { hideFromRecentGames: true },
    noPicture: {},
    outside: {}
  }
  const hasArt = test.mock.fn((id) => id !== 'noPicture')
  const order = ['a', 'hidden', 'removed', 'noPicture', 'b', 'explicit']
  const slides = galleryOrder(order, meta, hasArt)
  assert.deepEqual(slides, ['a', 'b'])
  assert.deepEqual(
    hasArt.mock.calls.map((c) => c.arguments[0]),
    ['a', 'noPicture', 'b']
  )
  assert.deepEqual(galleryOrder(['explicit', 'hidden'], meta, hasArt), [])
  assert.deepEqual(galleryOrder(['a'], meta, hasArt), ['a'])
})

test('automatic changes stop on blur, resume with a full dwell and never outlive the gallery', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const win = new EventTarget()
  const doc = Object.assign(new EventTarget(), { hidden: false, hasFocus: () => true })
  const advance = test.mock.fn()
  const stop = scheduleSlide(win, doc, advance)
  t.mock.timers.tick(slideInterval - 1)
  assert.equal(advance.mock.callCount(), 0)
  win.dispatchEvent(new Event('blur'))
  t.mock.timers.tick(slideInterval * 3)
  assert.equal(advance.mock.callCount(), 0)
  win.dispatchEvent(new Event('focus'))
  t.mock.timers.tick(slideInterval - 1)
  assert.equal(advance.mock.callCount(), 0)
  doc.hidden = true
  doc.dispatchEvent(new Event('visibilitychange'))
  t.mock.timers.tick(slideInterval)
  assert.equal(advance.mock.callCount(), 0)
  doc.hidden = false
  doc.dispatchEvent(new Event('visibilitychange'))
  t.mock.timers.tick(slideInterval)
  assert.equal(advance.mock.callCount(), 1)
  win.dispatchEvent(new Event('focus'))
  t.mock.timers.tick(slideInterval)
  assert.equal(advance.mock.callCount(), 1)
  stop()
  const close = scheduleSlide(win, doc, advance)
  close()
  win.dispatchEvent(new Event('focus'))
  t.mock.timers.tick(slideInterval)
  assert.equal(advance.mock.callCount(), 1)
})

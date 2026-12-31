import assert from 'node:assert/strict'
import test from 'node:test'
import {
  artworkHue,
  focusedPosition,
  artworkPosition,
  measureArtwork
} from '../src/utils/artwork.ts'
import { measureWordmark } from '../src/renderer/src/components/BigPicture/wordmark.ts'

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- Plain JavaScript test fixture.
function sample(width, height, colorAt) {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      data.set(colorAt(x, y), 4 * (x + width * y))
    }
  }
  return { width, height, data }
}

const clear = [0, 0, 0, 0]
const white = [255, 255, 255, 255]

test('the same vertical type on different transparent canvases keeps the same ink bounds', () => {
  for (const [width, height, left, top] of [
    [160, 90, 68, 22],
    [80, 80, 3, 7]
  ]) {
    const ink = sample(width, height, (x, y) => {
      if (x === 0 && y === 0) return [5, 5, 5, 8]
      const inGlyph = x >= left && x < left + 24 && y >= top && y < top + 46
      return inGlyph && ((x !== left + 9 && x % 2 === left % 2) || y === top) ? white : clear
    })
    const box = measureWordmark(ink)
    assert.ok(box)
    assert.deepEqual([box.left, box.top, box.width, box.height], [left - 1, top - 1, 26, 48])
  }
})

test('empty uploads, stray pixels and framed opaque artwork keep the text title', () => {
  assert.equal(measureWordmark(sample(80, 45, () => clear)), undefined)
  assert.equal(
    measureWordmark(sample(80, 45, (x, y) => (x === 5 && y === 7 ? white : clear))),
    undefined
  )
  assert.equal(measureWordmark(sample(80, 45, () => white)), undefined)
  assert.equal(
    measureWordmark(sample(80, 45, (x, y) => (x > 1 && x < 78 && y > 1 && y < 43 ? white : clear))),
    undefined
  )
})

test('only dark lettering gets a light keyline, regardless of invisible pixel colours', () => {
  // eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- Plain JavaScript test fixture.
  const letters = (foreground) =>
    sample(80, 45, (x, y) => (x % 3 && y > 2 ? foreground : [255, 255, 255, 0]))
  assert.equal(measureWordmark(letters([24, 32, 38, 255])).dark, true)
  assert.equal(measureWordmark(letters(white)).dark, false)
})

test('scene colour follows the illustration, ignoring paper, transparent pixels and isolated specks', () => {
  const blueScene = sample(48, 30, (x) => {
    if (x < 26) return white
    if (x < 38) return [240, 44, 58, 0]
    return [32, 148, 255, 255]
  })
  assert.ok(Math.abs(artworkHue(blueScene.data) - 209) < 12)
  const paper = sample(48, 30, (x, y) => (x + y === 1 ? [255, 0, 0, 255] : white))
  assert.equal(artworkHue(paper.data), undefined)
  const vermilion = sample(48, 30, (x) => (x % 2 ? [240, 17, 38, 255] : [240, 38, 17, 255]))
  assert.equal(artworkHue(vermilion.data), 0)
})

test('the same JPEG in the CLI and a nearest-neighbor browser canvas yields the same framing', () => {
  // Deliberately include both fractional pixel centres and exact pixel boundaries.
  for (const [w, h] of [
    [577, 423],
    [384, 240],
    [1440, 810]
  ]) {
    // eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- Plain JavaScript test fixture.
    const pixel = (x, y) => [x % 253, y % 237, (x * 197 + y * 71) % 256, 255]
    const full = sample(w, h, pixel)
    const canvas = sample(192, 120, (x, y) =>
      pixel(Math.ceil(((x + 0.5) * w) / 192) - 1, Math.ceil(((y + 0.5) * h) / 120) - 1)
    )
    const cli = measureArtwork(full.data, w, h)
    const ui = measureArtwork(canvas.data, 192, 120)
    assert.deepEqual(cli, ui)
    assert(ui.columns.some((value) => value > 0))
  }
})

test('a focus follows the subject across TV, tablet and phone crops without exposing empty edges', () => {
  const sourceWidth = 3.1
  for (const screen of [16 / 9, 2560 / 1600, 2360 / 1640, 2622 / 1206]) {
    const fraction = screen / sourceWidth
    const travel = 1 - fraction
    const detail = measureArtwork(sample(48, 30, () => white).data, 48, 30)
    const pos = artworkPosition(detail, sourceWidth, screen, { x: 61 })
    assert.equal(pos.x, focusedPosition(61, fraction, 0.5))
    assert.equal(pos.y, 50)
    const offset = (pos.x / 100) * travel
    assert.ok(Math.abs((0.61 - offset) / fraction - 0.5) < 0.01)
  }
  assert.equal(focusedPosition(0, 0.45, 0.5), 0)
  assert.equal(focusedPosition(100, 0.45, 0.5), 100)
  assert.equal(focusedPosition(40, 1.3, 0.4), 50)
  assert.equal(focusedPosition(48, 0.5, 0.4), 56)
})

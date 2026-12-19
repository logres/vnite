import test from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import {
  planUhdArtwork,
  shouldUseUhdArtwork,
  tryUpscaleUhdArtwork
} from '../src/main/features/game/services/uhdArtwork.ts'

test('UHD defaults apply only to automatic HD adds without an explicit opt-out or custom scale', () => {
  const defaults = { hdEnabled: true, uhdEnabled: true }
  assert.equal(shouldUseUhdArtwork(defaults), true)
  assert.equal(shouldUseUhdArtwork({ hdEnabled: true }), true)
  assert.equal(shouldUseUhdArtwork({ ...defaults, upscaleEnabled: true }), true)
  for (const optOut of [
    { hdEnabled: false },
    { uhdEnabled: false },
    { upscaleEnabled: false },
    { optionsOverride: { scale: 0 } },
    { optionsOverride: { scale: 2, model: 'realesrgan-x4plus' } }
  ]) {
    assert.equal(shouldUseUhdArtwork({ ...defaults, ...optOut }), false)
  }
})

test('posters and backgrounds reach their target size while retaining the original aspect ratio', () => {
  assert.deepEqual(planUhdArtwork('cover', 600, 900), {
    width: 1600,
    height: 2400,
    options: { model: 'realesrgan-x4plus-anime', scale: 4 }
  })
  assert.deepEqual(planUhdArtwork('background', 1920, 1200), {
    width: 3840,
    height: 2400,
    options: { model: 'realesr-animevideov3', scale: 2 }
  })
  assert.deepEqual(planUhdArtwork('background', 1200, 630), {
    width: 4572,
    height: 2400,
    options: { model: 'realesrgan-x4plus-anime', scale: 4 }
  })
  const wide = planUhdArtwork('background', 3840, 1240)
  assert.equal(wide.height, 2400)
  assert.ok(Math.abs(wide.width / wide.height - 3840 / 1240) < 0.001)
})

test('sufficiently large images and excessive inputs or outputs do not require GPU work', () => {
  assert.equal(planUhdArtwork('cover', 1600, 2400), undefined)
  assert.equal(planUhdArtwork('background', 3840, 2400), undefined)
  assert.equal(planUhdArtwork('background', 30_000, 1000), undefined)
  assert.equal(planUhdArtwork('background', 8000, 1000), undefined)
  assert.equal(planUhdArtwork('background', 6000, 2200), undefined)
})

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type
function makeImage(width, height) {
  return sharp({ create: { width, height, channels: 3, background: '#dfabe1' } })
    .png()
    .toBuffer()
}

test('UHD checks AI output then resizes to target exactly', async () => {
  const source = await makeImage(100, 150)
  let called = 0
  const result = await tryUpscaleUhdArtwork(
    source,
    'cover',
    async (input, options) => {
      called++
      assert.equal(input, source)
      assert.deepEqual(options, { model: 'realesrgan-x4plus-anime', scale: 4 })
      return makeImage(400, 600)
    },
    (error) => assert.fail(error)
  )
  const { width, height } = await sharp(result).metadata()
  assert.equal(called, 1)
  assert.equal(width, 1600)
  assert.equal(height, 2400)
})

test('an enhancement failure or invalid output retains the original bytes', async () => {
  const source = await makeImage(100, 150)
  for (const upscale of [
    async () => {
      throw new Error('GPU unavailable')
    },
    async () => Buffer.from('bad output'),
    async () => makeImage(100, 150)
  ]) {
    const errors = []
    const result = await tryUpscaleUhdArtwork(source, 'cover', upscale, (error) =>
      errors.push(error)
    )
    assert.equal(result, source)
    assert.equal(errors.length, 1)
  }
  const highResolution = await makeImage(1600, 2400)
  const result = await tryUpscaleUhdArtwork(
    highResolution,
    'cover',
    async () => assert.fail('already large artwork must bypass the upscaler'),
    (error) => assert.fail(error)
  )
  assert.equal(result, highResolution)
})

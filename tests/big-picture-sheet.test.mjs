import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { compileFunction } from 'node:vm'
import sharp from 'sharp'
import ts from 'typescript'
import * as artwork from '../src/utils/artwork.ts'
import * as cache from '../src/main/features/system/services/artworkCache.ts'

// Resolve the two Vite imports without booting Electron. The JPEG generation,
// sampling and WebP compositor are the same implementations the CLI ships.
const { outputText } = ts.transpileModule(
  readFileSync(new URL('../src/main/features/cli/frameSheet.ts', import.meta.url), 'utf8'),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }
)
const api = {}
const dependencies = {
  '@appUtils': artwork,
  '../system/services/artworkCache': cache,
  sharp: { default: sharp }
}
compileFunction(outputText, ['require', 'exports'])((name) => dependencies[name], api)

test('the four CLI strips show the selected edge of a panorama, in device order', async () => {
  const half = { width: 800, height: 400, channels: 3 }
  const left = await sharp({ create: { ...half, background: '#2277fe' } })
    .png()
    .toBuffer()
  const bg = await sharp({ create: { ...half, width: 1600, background: '#f35a23' } })
    .composite([{ input: left, left: 0, top: 0 }])
    .png()
    .toBuffer()
  for (const x of [0, 100]) {
    const sheet = await api.previewFrames(bg, { x })
    const { data, info } = await sharp(Buffer.from(sheet.base64, 'base64'))
      .removeAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true })
    assert.equal(sheet.mime, 'image/webp')
    assert.equal(info.width, sheet.width)
    assert.equal(info.height, sheet.height)
    assert.deepEqual(
      sheet.panels.map((p) => p.viewport),
      [
        [2560, 1600],
        [3840, 2160],
        [2360, 1640],
        [2622, 1206]
      ]
    )
    for (const panel of sheet.panels) {
      assert.equal(panel.x, x)
      assert.equal(panel.y, 50)
      const [w, h] = panel.viewport
      assert.equal(panel.height, Math.round((info.width * h) / w))
      const offset =
        info.channels *
        ((panel.top + Math.floor(panel.height / 2)) * info.width + Math.floor(info.width / 2))
      const red = data[offset],
        blue = data[offset + 2]
      assert(x === 0 ? blue > red + 120 : red > blue + 120)
    }
    assert.equal(sheet.panels.at(-1).top + sheet.panels.at(-1).height, info.height)
  }
})

test('focus stays relative to the original illustration after excluding a printed border', () => {
  const detail = { columns: Array(48).fill(0), rows: Array(30).fill(0) }
  assert.deepEqual(artwork.artworkPosition(detail, 2.5, 1, { x: 70, inset: [0, 0, 0, 20] }), {
    x: 75,
    y: 50
  })
  assert.deepEqual(artwork.artworkPosition(detail, 0.4, 1, { y: 70, inset: [20, 0, 0, 0] }), {
    x: 50,
    y: 85
  })
  assert.deepEqual(artwork.artworkPosition(detail, 2.5, 1, { x: 0, inset: [0, 0, 0, 20] }), {
    x: 0,
    y: 50
  })
})

test('all four crops omit only the requested border without changing the source', async () => {
  const original = await sharp({
    create: { width: 600, height: 400, channels: 3, background: '#007afa' }
  })
    .extend({ top: 50, right: 150, bottom: 50, left: 250, background: '#fb2408' })
    .png()
    .toBuffer()
  const before = Buffer.from(original)
  const sheet = await api.previewFrames(original, { x: 0, y: 100, inset: [10, 15, 10, 25] })
  assert.deepEqual(original, before)
  const { data, info } = await sharp(Buffer.from(sheet.base64, 'base64'))
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
  for (const panel of sheet.panels) {
    for (const y of [10, panel.height - 10]) {
      for (const x of [10, info.width - 10]) {
        const offset = ((panel.top + y) * info.width + x) * info.channels
        assert(
          data[offset + 2] > data[offset] + 135,
          'unwanted printed band visible on ' + panel.viewport
        )
      }
    }
  }
})

test('a missing or corrupt image cannot produce a misleading sheet', async () => {
  await assert.rejects(api.previewFrames(null, {}))
  await assert.rejects(api.previewFrames(Buffer.from('not a picture'), {}))
})

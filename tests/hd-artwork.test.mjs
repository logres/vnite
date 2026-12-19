import test from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import {
  chooseArtwork,
  exactGridId,
  releaseArtwork,
  ratedVndbCover,
  resolveArtwork,
  steamArtwork,
  uniqueSteamLink
} from '../src/main/features/scraper/services/hdArtwork.ts'
import { cropPosition } from '../src/renderer/src/components/BigPicture/artwork.ts'

const link = { url: 'https://store.steampowered.com/app/98765/example/' }
const box = {
  url: 'https://t.vndb.org/cv/12/412.jpg',
  type: 'pkgfront',
  sexual: 0,
  votecount: 1,
  violence: 0,
  dims: [1200, 1800]
}
const release = {
  vns: [{ id: 'v42', title: 'Tales 2', rtype: 'complete' }],
  platforms: ['win'],
  extlinks: [link],
  images: [box]
}

test('only link an unambiguous, complete Windows release of this VN', () => {
  const result = releaseArtwork('v42', { results: [release], more: false })
  assert.equal(result.steamId, '98765')
  assert.equal(result.cover, box.url)
  assert.equal(releaseArtwork('v42', { results: [release], more: true }).steamId, undefined)
  for (const other of [
    { ...release, vns: [...release.vns, { id: 'v43' }] },
    { ...release, platforms: ['ps4'] },
    { ...release, vns: [{ id: 'v42', rtype: 'trial' }] },
    { ...release, vns: [{ id: 'v43', rtype: 'complete' }] }
  ]) {
    assert.equal(releaseArtwork('v42', { results: [other] }).steamId, undefined)
  }
  assert.equal(uniqueSteamLink([link, { url: 'https://store.steampowered.com/app/9' }]), undefined)
  assert.equal(uniqueSteamLink([{ url: 'https://other.invalid/app/98765' }]), undefined)
})
test('do not confuse similarly named titles or take a random exact match', () => {
  const games = [
    { id: 1, name: 'Tales 2' },
    { id: 2, name: 'Tales' }
  ]
  assert.equal(exactGridId(['Ｔａｌｅｓ'], games), 2)
  assert.equal(exactGridId(['Tales 3'], games), undefined)
  assert.equal(exactGridId(['Tales'], [...games, { id: 3, name: 'Tales' }]), undefined)
})
test('localized, hashed Steam paths stay under the requested app', () => {
  const path = 'a'.repeat(40) + '/logo_schinese_2x.png'
  const r = steamArtwork(
    '12',
    {
      library_logo: { image2x: { schinese: path, english: 'logo.png' } },
      library_hero: { image2x: { english: 'https://example.invalid/img.jpg' } }
    },
    'schinese'
  )
  assert.ok(r.logo[0].endsWith('/apps/12/' + path))
  assert.ok(r.background[0].endsWith('/apps/12/capsule_616x353_2x.jpg'))
  assert.ok(r.background.every((url) => !url.includes('hero')))
  assert.deepEqual(steamArtwork('../', {}, 'english'), {})
})
test('reject corrupt, opaque, blank and oversized logos before picking a transparent one', async () => {
  const logo = await sharp({
    create: { width: 600, height: 300, channels: 4, background: '#00000000' }
  })
    .png()
    .toBuffer()
  const ink = await sharp({ create: { width: 300, height: 100, channels: 3, background: '#f00' } })
    .png()
    .toBuffer()
  const valid = await sharp(logo)
    .composite([{ input: ink }])
    .png()
    .toBuffer()
  const replies = [
    new Response('broken'),
    new Response(ink),
    new Response(logo),
    new Response(valid, { headers: { 'content-length': '24000000' } }),
    new Response(valid)
  ]
  const candidates = replies.map((_, i) => ({ url: String(i), source: 'grid' }))
  const chosen = await chooseArtwork(
    'logo',
    candidates,
    async (url) => replies[Number(url)],
    new AbortController().signal
  )
  assert.deepEqual(chosen, valid)
})
test('VNDB to Steam resolves each type, retains a manual background, and skips unused queries', async () => {
  const calls = []
  const cover = await sharp({
    create: { width: 600, height: 900, channels: 3, background: '#afc' }
  })
    .png()
    .toBuffer()
  const request = {
    provider: 'vndb',
    id: '42',
    names: ['Tales 2'],
    relatedSites: [],
    originals: {},
    manualBackground: true,
    language: 'english'
  }
  const r = await resolveArtwork(
    request,
    async (url, opts) => {
      calls.push(url)
      if (url.includes('/kana/release')) {
        const query = JSON.parse(opts.body)
        assert.deepEqual(query.filters.slice(2), [
          ['official', '=', 1],
          ['patch', '!=', 1]
        ])
        return Response.json({ results: [{ ...release, images: [] }] })
      }
      if (url.endsWith('/info/98765')) return Response.json({ data: {} })
      if (url.endsWith('/98765/library_600x900_2x.jpg')) return new Response(cover)
      return new Response(null, { status: 404 })
    },
    async (names, id, kinds) => {
      calls.push(kinds.join(',') + '@' + id)
      return {}
    }
  )
  assert.deepEqual(r.cover, cover)
  assert.equal(r.background, undefined)
  assert.ok(!calls.some((c) => c.includes('capsule_616') || c.includes('header')))
  assert.ok(calls.includes('logo@98765'))
})
test('optional lookups can all fail without breaking an add', async () => {
  const r = await resolveArtwork(
    {
      provider: 'vndb',
      id: 'v12',
      names: ['Example'],
      relatedSites: [],
      originals: {},
      manualBackground: false,
      language: 'english'
    },
    async () => {
      throw Error('offline')
    },
    async () => {
      throw Error('offline')
    }
  )
  assert.equal(r.cover, undefined)
  assert.equal(r.logo, undefined)
})
test('wide crops find detail on either side and center a uniform image', () => {
  const row = Array(60).fill(0)
  assert.equal(cropPosition(row, 0.5, 0.68), 50)
  row[53] = 100
  assert.ok(cropPosition(row, 0.5, 0.68) > 75)
  assert.ok(cropPosition(row.reverse(), 0.5, 0.32) < 25)
})

test('prefer a much sharper VNDB cover to a small Steam capsule, without probing 1x again', async () => {
  const small = await sharp({
    create: { width: 600, height: 900, channels: 3, background: '#cef' }
  })
    .jpeg()
    .toBuffer()
  const large = await sharp(small).resize(1200, 1800).jpeg().toBuffer()
  const calls = []
  const r = await resolveArtwork(
    {
      provider: 'vndb',
      id: 'v42',
      names: ['Tales 2'],
      relatedSites: [link],
      manualBackground: true,
      language: 'english',
      originals: { cover: [box.url] }
    },
    async (url) => {
      calls.push(url)
      if (url.includes('/kana/release')) return Response.json({ results: [] })
      if (url.endsWith('/info/98765')) return Response.json({ data: {} })
      if (url === box.url) return new Response(large)
      if (url.endsWith('_2x.jpg')) return new Response(small)
      throw Error('no logo')
    },
    async () => ({})
  )
  assert.deepEqual(r.cover, large)
  assert.ok(!calls.some((url) => url.endsWith('600x900.jpg')))
})

test('automatic imports never fetch gallery images or community heroes, even without Steam artwork', async () => {
  const calls = []
  const gallery = 'https://t.vndb.org/sf/10/110.jpg'
  const result = await resolveArtwork(
    {
      provider: 'vndb',
      id: 'v42',
      names: ['Tales 2'],
      relatedSites: [],
      manualBackground: false,
      language: 'english',
      originals: { background: [gallery] }
    },
    async (url) => {
      calls.push(url)
      return Response.json({ results: [] })
    },
    async (_names, _steam, kinds) => {
      calls.push(...kinds)
      return { background: [gallery] }
    }
  )
  assert.equal(result.background, undefined)
  assert.ok(!calls.includes('background') && !calls.includes(gallery))
})
test('VNDB automatic poster lookup only requests the cover and checks its rating', async () => {
  for (const image of [
    box,
    { ...box, votecount: 0 },
    { ...box, sexual: 0.1 },
    { ...box, violence: 1 },
    null
  ]) {
    const fields = []
    const result = await ratedVndbCover('v42', async (_url, opts) => {
      fields.push(JSON.parse(opts.body).fields)
      return Response.json({ results: [{ image }] })
    })
    assert.deepEqual(result, image === box ? [box.url] : [])
    assert.ok(!fields[0].includes('screenshots'))
  }
})

test('Steam store posters stay scoped to the requested app, never its library scene', async () => {
  const filename = 'b'.repeat(40) + '/capsule_616x353_schinese_2x.jpg'
  const image = await sharp({
    create: { width: 1232, height: 706, channels: 3, background: '#fff' }
  })
    .jpeg()
    .toBuffer()
  const calls = []
  const result = await resolveArtwork(
    {
      provider: 'steam',
      id: '123',
      names: ['Example'],
      relatedSites: [],
      manualBackground: false,
      language: 'schinese',
      originals: {}
    },
    async (url) => {
      calls.push(url)
      if (url.includes('GetItems'))
        return Response.json({
          response: {
            store_items: [{ appid: 123, success: 1, assets: { main_capsule_2x: filename } }]
          }
        })
      if (url.endsWith('/apps/123/' + filename)) return new Response(image)
      throw Error('missing')
    },
    async () => ({})
  )
  assert.deepEqual(result.background, image)
  assert.ok(!calls.some((url) => url.includes('hero')))
})

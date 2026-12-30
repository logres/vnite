import assert from 'node:assert/strict'
import test from 'node:test'
import { searchLibrary } from '../src/renderer/src/stores/game/librarySearch.ts'

const games = {
  first: {
    name: '9-nine- 天色天歌天籁音',
    originalName: '９－ｎｉｎｅ－そらいろそらうたそらのおと',
    developers: ['Palette'],
    releaseDate: '2018-04-27',
    genres: ['视觉小说']
  },
  second: {
    name: '白色相簿₂　Mini',
    originalName: 'WHITE ALBUM 2 〜Mini〜',
    sortName: 'WA2',
    developers: ['AQUAPLUS'],
    tags: ['校园'],
    description: '冬天的街道'
  },
  hidden: { name: 'White Album 2', developers: ['Palette'] }
}
const ids = ['second', 'first']
// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- Plain JavaScript test fixture.
const matches = (query) => searchLibrary(query, ids, (id) => games[id])

test('search ignores title separators, letter width, casing and stray whitespace', () => {
  for (const q of ['9nine', '９ ＮＩＮＥ 天色', '   9 - NiNe-   ', 'そらいろ']) {
    assert.deepEqual(matches(q), ['first'], q)
  }
  for (const q of ['白色相簿2mini', 'whitealbum2', 'ＷＡ２', 'mini   相簿', '白色　相簿']) {
    assert.deepEqual(matches(q), ['second'], q)
  }
})

test('terms combine across titles, developer, tags and date inside the supplied scope only', () => {
  assert.deepEqual(matches('palette 2018 视觉'), ['first'])
  assert.deepEqual(matches('校园 Mini AQUAPLUS'), ['second'])
  assert.deepEqual(matches('white album'), ['second'])
  assert.deepEqual(matches('winter'), [])
  assert.deepEqual(matches('冬天'), [])
  assert.deepEqual(matches('   '), ids)
  assert.deepEqual(matches('!!!'), [])
  assert.deepEqual(
    searchLibrary('palette', [], () => assert.fail('empty scope')),
    []
  )
  assert.deepEqual(
    searchLibrary('9nine', ['stale'], () => undefined),
    []
  )
})

test('narrowing the query never silently switches to plot text or source IDs', () => {
  const scope = [
    { name: '京都' },
    { name: '夜行', description: '都市生活', vndbId: 'v1337' },
    { name: '灯塔', description: '远离都市' }
  ]
  const ids = Object.keys(scope)
  for (const query of ['都市', '夜行 都市', 'v1337']) {
    assert.deepEqual(
      searchLibrary(query, ids, (id) => scope[id]),
      []
    )
  }
  assert.deepEqual(
    searchLibrary('都', ids, (id) => scope[id]),
    ['0']
  )
})

test('typing reuses normalized fields, skips descriptions and sees edits immediately', () => {
  let titles = 0
  let descriptions = 0
  let document = {
    get name() {
      titles++
      return '星海漫游'
    },
    get description() {
      descriptions++
      return '冬天的街道'
    }
  }
  for (const query of ['星', '星海', '星海漫游']) {
    assert.deepEqual(
      searchLibrary(query, ['one'], () => document),
      ['one']
    )
  }
  assert.equal(descriptions, 0)
  assert.equal(titles, 1)
  for (const query of ['冬天', '街道', '不存在']) {
    const matches = searchLibrary(query, ['one'], () => document)
    assert.deepEqual(matches, [])
  }
  assert.equal(descriptions, 0)
  document = { name: '春日', description: '雨中的车站' }
  assert.deepEqual(
    searchLibrary('星海', ['one'], () => document),
    []
  )
  assert.deepEqual(
    searchLibrary('冬天', ['one'], () => document),
    []
  )
  assert.deepEqual(
    searchLibrary('春日', ['one'], () => document),
    ['one']
  )
})

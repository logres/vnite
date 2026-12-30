import assert from 'node:assert/strict'
import test from 'node:test'
import {
  buildShelves,
  entryGame,
  navigate,
  resolveFocus,
  switchShelf
} from '../src/renderer/src/components/BigPicture/navigation.ts'

const ids = Array.from({ length: 25 }, (_, i) => String(i))
const labels = { all: 'All', recent: 'Recent', frequent: 'Top' }
const shelves = buildShelves(
  ids,
  [
    { _id: 'second', sort: 2, name: 'Other', games: ['7', '9'] },
    { _id: 'empty', sort: 1, name: 'Invalid', games: ['gone'] },
    { _id: 'first', sort: 0, name: 'Test', games: ['4', 'gone', '3', '4'] }
  ],
  (id) => ({ playTime: Number(id) }),
  labels
)

test('valid local games only, top five by time, manual collection order and no duplicates', () => {
  assert.deepEqual(
    shelves.map((s) => s.name),
    ['All', 'Top', 'Test', 'Other']
  )
  assert.deepEqual(shelves[1].ids, ['24', '23', '22', '21', '20'])
  assert.deepEqual(shelves[2].ids, ['4', '3'])
  assert.equal(buildShelves([], [], () => undefined, labels).length, 1)
})
test('recent uses the last session and frequent uses play time, respecting hidden and unplayed games', () => {
  const records = {
    old: { playTime: 9000, lastRunDate: '2025-01-01' },
    hidden: { playTime: 10000, lastRunDate: '2026-05-16', hideFromRecentGames: true },
    invalid: { playTime: 0, lastRunDate: 'bad-date' },
    new: { playTime: 0, lastRunDate: '2026-05-15T15:50:00Z' },
    earlier: { playTime: 100, lastRunDate: '2026-05-15T23:30:00+08:00' }
  }
  const games = [...Object.keys(records), 'missing']
  const groups = buildShelves(games, [], (id) => records[id], labels)
  assert.deepEqual(
    groups.map(({ key, ids }) => [key, ids]),
    [
      ['all', games],
      ['recent', ['new', 'earlier', 'old']],
      ['frequent', ['old', 'earlier']]
    ]
  )
  const many = buildShelves(
    ids,
    [],
    (id) => ({
      playTime: 0,
      lastRunDate: new Date(2026, 0, 1, Number(id)).toISOString()
    }),
    labels
  )
  assert.deepEqual(many[1].ids, ['24', '23', '22', '21', '20'])
  assert.equal(many.length, 2)
  const first = switchShelf({ id: '21' }, many, 'next')
  assert.equal(first.id, '24')
  const back = switchShelf(navigate(first, many, 'right'), many, 'previous')
  assert.equal(back.id, '21')
  assert.equal(switchShelf(back, many, 'next').id, '23')
})
test('unused directions leave the current selection and shelf position alone', () => {
  const selected = { id: '3' }
  assert.equal(navigate(selected, shelves, 'down'), selected)
  const single = buildShelves(['3'], [], () => undefined, labels)
  assert.equal(navigate(selected, single, 'right'), selected)
  const grid = navigate(selected, single, 'up')
  assert.equal(navigate(grid, single, 'down'), grid)
  assert.equal(navigate(grid, single, 'left'), grid)
})

test('home and grid each reach all 25 games in at most four moves from every start', () => {
  for (const grid of [true, false])
    for (const start of ids) {
      const root = grid ? navigate({ id: start }, shelves, 'up') : { id: start }
      const seen = new Set([start])
      let queue = [root]
      for (let depth = 0; depth < 4; depth++) {
        const next = []
        for (const f of queue)
          for (const action of [
            'left',
            'right',
            ...(grid ? ['up', 'down'] : ['previous', 'next'])
          ]) {
            const to = navigate(f, shelves, action)
            if (!seen.has(to.id)) {
              seen.add(to.id)
              next.push(to)
            }
          }
        queue = next
      }
      assert.equal(seen.size, 25)
    }
})
test('opening keeps focus, shoulders remember group positions, back cancels, confirm selects', () => {
  let f = navigate({ id: '22' }, shelves, 'next')
  assert.equal(f.id, '2')
  f = navigate(f, shelves, 'library')
  assert.equal(f.id, '2')
  f = navigate(f, shelves, 'previous')
  assert.equal(f.id, '7')
  f = navigate(f, shelves, 'left')
  assert.equal(f.id, '9')
  f = navigate(f, shelves, 'next')
  assert.equal(f.id, '2')
  f = navigate(f, shelves, 'previous')
  assert.equal(f.id, '9')
  assert.deepEqual(navigate(f, shelves, 'back'), { id: '2' })
  const picked = navigate(f, shelves, 'confirm')
  assert.equal(picked.id, '9')
  assert.equal(picked.library, undefined)
  assert.equal(resolveFocus(picked, shelves).shelf.key, 'collection/second')
  assert.equal(navigate(picked, shelves, 'right').id, '7')
  assert.equal(navigate(navigate(picked, shelves, 'library'), shelves, 'next').id, '2')
})
test('partial rows wrap by column across pages; deleted titles and empty libraries remain safe', () => {
  for (let count = 1; count < 57; count++) {
    const list = Array.from({ length: count }, (_, i) => String(i))
    const groups = buildShelves(list, [], () => undefined, labels)
    for (const id of list) {
      const f = navigate({ id }, groups, 'library')
      for (const [a, b] of [
        ['right', 'left'],
        ['down', 'up']
      ]) {
        const next = navigate(f, groups, a)
        assert.ok(list.includes(next.id))
        assert.equal(navigate(next, groups, b).id, id)
      }
    }
  }
  const f = navigate({ id: '22' }, shelves, 'up')
  assert.equal(
    resolveFocus(
      f,
      buildShelves(['other'], [], () => undefined, labels)
    ).id,
    'other'
  )
  assert.equal(
    navigate(
      f,
      buildShelves([], [], () => undefined, labels),
      'back'
    ).id,
    ''
  )
})

test('only a stream entry highlights the last running game that can be shown', () => {
  const allowed = new Set(['first', 'latest'])
  const canResume = allowed.has.bind(allowed)
  const live = ['first', 'latest', 'hidden', 'removed']
  assert.equal(entryGame('other', true, live, canResume), 'latest')
  assert.equal(entryGame('first', true, live, canResume), 'first')
  assert.equal(entryGame('other', false, live, canResume), 'other')
  assert.equal(entryGame('other', true, ['hidden'], canResume), 'other')
  assert.equal(entryGame('other', true, [], canResume), 'other')
  assert.deepEqual(live, ['first', 'latest', 'hidden', 'removed'])
})

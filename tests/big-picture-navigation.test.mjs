import assert from 'node:assert/strict'
import test from 'node:test'
import {
  buildShelves,
  entryGame,
  navigate,
  resolveFocus
} from '../src/renderer/src/components/BigPicture/navigation.ts'

const ids = Array.from({ length: 25 }, (_, i) => String(i))
const labels = { all: 'All', frequent: 'Top' }
const shelves = buildShelves(
  ids,
  [
    { _id: 'second', sort: 2, name: 'Other', games: ['7', '9'] },
    { _id: 'empty', sort: 1, name: 'Invalid', games: ['gone'] },
    { _id: 'first', sort: 0, name: 'Test', games: ['4', 'gone', '3', '4'] }
  ],
  (id) => Number(id),
  labels
)

test('valid local games only, top five by time, manual collection order and no duplicates', () => {
  assert.deepEqual(
    shelves.map((s) => s.name),
    ['All', 'Top', 'Test', 'Other']
  )
  assert.deepEqual(shelves[1].ids, ['24', '23', '22', '21', '20'])
  assert.deepEqual(shelves[2].ids, ['4', '3'])
  assert.equal(buildShelves([], [], () => 0, labels).length, 1)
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
  assert.deepEqual(navigate(f, shelves, 'confirm'), { id: '9' })
})
test('partial rows wrap by column across pages; deleted titles and empty libraries remain safe', () => {
  for (let count = 1; count < 57; count++) {
    const list = Array.from({ length: count }, (_, i) => String(i))
    const groups = buildShelves(list, [], () => 0, labels)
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
      buildShelves(['other'], [], () => 0, labels)
    ).id,
    'other'
  )
  assert.equal(
    navigate(
      f,
      buildShelves([], [], () => 0, labels),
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

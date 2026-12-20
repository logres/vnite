import assert from 'node:assert/strict'
import test from 'node:test'
import {
  acceptsAction,
  requestPhase
} from '../src/renderer/src/components/BigPicture/transition.ts'
import { resolveFocus } from '../src/renderer/src/components/BigPicture/navigation.ts'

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
  for (const action of ['left', 'right', 'up', 'down', 'library', 'previous', 'next']) {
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

import assert from 'node:assert/strict'
import test from 'node:test'
import { kirikiriTouchArgument } from '../src/main/features/launcher/services/kirikiri.ts'

const compatible = { version: '1.4.0.8', configured: false }

test('a streamed Big Picture launch converts touch to mouse for supported Kirikiri Z only', () => {
  assert.equal(kirikiriTouchArgument(compatible, undefined, true), '-ignoretouch=true')
  assert.equal(kirikiriTouchArgument(compatible, undefined, false), undefined)
  assert.equal(kirikiriTouchArgument(null, undefined, true), undefined)
})

test('auto respects a game config even in a stream and does not leak between sessions', () => {
  const existing = { ...compatible, configured: true }
  assert.equal(kirikiriTouchArgument(existing, undefined, true), undefined)
  assert.equal(kirikiriTouchArgument(compatible, 'auto', true), '-ignoretouch=true')
  assert.equal(kirikiriTouchArgument(compatible, 'auto', false), undefined)
  assert.equal(kirikiriTouchArgument(existing, 'auto', true), undefined)
})

test('per-game overrides can test either input path without editing the game', () => {
  assert.equal(kirikiriTouchArgument(compatible, 'mouse', false), '-ignoretouch=true')
  assert.equal(
    kirikiriTouchArgument({ ...compatible, configured: true }, 'native', true),
    '-ignoretouch=false'
  )
  assert.equal(kirikiriTouchArgument(null, 'mouse', true), undefined)
  assert.equal(kirikiriTouchArgument(compatible, 'unknown', true), undefined)
})

test('the engine must be at least 1.3 and the version must be trustworthy, even for an override', () => {
  for (const version of ['1.2.0.3', '1.2.99.90', '', '1.4?', '1', '2.0.0.0']) {
    for (const mode of ['auto', 'mouse', 'native']) {
      assert.equal(kirikiriTouchArgument({ ...compatible, version }, mode, true), undefined)
    }
  }
  for (const version of ['1.3.0.0', '1.10.0.0']) {
    assert.equal(
      kirikiriTouchArgument({ ...compatible, version }, 'auto', true),
      '-ignoretouch=true'
    )
  }
})

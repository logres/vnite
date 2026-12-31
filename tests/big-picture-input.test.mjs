import assert from 'node:assert/strict'
import test from 'node:test'
import { createGamepadReader } from '../src/renderer/src/components/BigPicture/input.ts'

/** @returns {Pick<Gamepad, 'index' | 'mapping' | 'axes' | 'buttons'>} */
// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- Node runs this fixture as plain JavaScript.
function pad(index = 0, buttons = [], axes = [0, 0]) {
  return {
    index,
    mapping: 'standard',
    buttons: Array.from({ length: 16 }, (_, i) => ({
      pressed: buttons.includes(i),
      touched: buttons.includes(i),
      value: buttons.includes(i) ? 1 : 0
    })),
    axes
  }
}

test('first Start press works, then buttons require release, including after reset', () => {
  const reader = createGamepadReader()
  assert.equal(reader.poll([pad(0, [9])], 0), 'menu')
  reader.reset()
  assert.equal(reader.poll([pad(0, [9])], 20), null)
  assert.equal(reader.poll([pad()], 40), null)
  assert.equal(reader.poll([pad(0, [9])], 60), 'menu')
  assert.equal(reader.poll([pad(0, [9])], 80), null)
})

test('face buttons, shoulders and stick clicks trigger on rising edges', () => {
  const reader = createGamepadReader()
  for (const [button, action] of [
    [0, 'confirm'],
    [1, 'back'],
    [2, 'artwork'],
    [3, 'library'],
    [4, 'previous'],
    [5, 'next'],
    [6, 'previousGroup'],
    [7, 'nextGroup'],
    [8, 'gallery'],
    [10, 'effects'],
    [11, 'music']
  ]) {
    assert.equal(reader.poll([pad(0, [button])], button * 100), action)
    assert.equal(reader.poll([pad(0, [button])], button * 100 + 10), null)
    reader.poll([pad()], button * 100 + 20)
  }
})

test('light pressure and a wavering half pull never skip a second group', () => {
  const reader = createGamepadReader()
  const controller = pad()
  const moves = [0.1, 0.6, 0.48, 0.58, 1, 0.1, 0.75].map((value, i) => {
    controller.buttons[7] = { value, pressed: value > 0.05, touched: true }
    return reader.poll([controller], i * 200)
  })
  assert.deepEqual(moves, [null, 'nextGroup', null, null, null, null, 'nextGroup'])
})

test('D-pad repeats after a delay and stops on release', () => {
  const reader = createGamepadReader()
  assert.equal(reader.poll([pad(0, [14])], 0), 'left')
  assert.equal(reader.poll([pad(0, [14])], 349), null)
  assert.equal(reader.poll([pad(0, [14])], 350), 'left')
  assert.equal(reader.poll([pad(0, [14])], 459), null)
  assert.equal(reader.poll([pad(0, [14])], 460), 'left')
  reader.poll([pad()], 470)
  assert.equal(reader.poll([pad(0, [12])], 480), 'up')
})

test('stick uses engage and release thresholds with hysteresis', () => {
  const reader = createGamepadReader()
  assert.equal(reader.poll([pad(0, [], [0.45, 0])], 0), null)
  assert.equal(reader.poll([pad(0, [], [0.6, 0])], 10), 'right')
  assert.equal(reader.poll([pad(0, [], [0.4, 0])], 20), null)
  assert.equal(reader.poll([pad(0, [], [0.2, 0])], 30), null)
  assert.equal(reader.poll([pad(0, [], [-0.6, 0])], 40), 'left')
})

test('reset blocks held direction until it changes or releases', () => {
  const reader = createGamepadReader()
  assert.equal(reader.poll([pad(0, [15])], 0), 'right')
  reader.reset()
  assert.equal(reader.poll([pad(0, [15])], 1000), null)
  assert.equal(reader.poll([pad()], 1010), null)
  assert.equal(reader.poll([pad(0, [15])], 1020), 'right')
})

test('multiple pads and hot plug are tracked independently', () => {
  const reader = createGamepadReader()
  assert.equal(reader.poll([pad(0, [0]), pad(1)], 0), 'confirm')
  assert.equal(reader.poll([pad(0, [0]), pad(1, [1])], 10), 'back')
  reader.poll([null, pad(1, [1])], 20)
  assert.equal(reader.poll([pad(0, [0]), pad(1, [1])], 30), 'confirm')
})

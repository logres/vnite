import assert from 'node:assert/strict'
import test from 'node:test'
import * as games from '../src/main/features/monitor/services/gameState.ts'

const path = 'D:\\VN\\Story\\game.exe'
const second = 'E:\\VN\\Story\\game.exe'
const defaults = {
  enabled: true,
  swipeUp: 'wheelUp',
  swipeDown: 'off',
  twoFingerTap: 'rightClick'
}

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- Plain Node test fixture.
function doc(id, exe, changes = {}, extend = false) {
  return {
    _id: id,
    launcher: {
      mode: 'file',
      fileConfig: { path: exe, monitorPath: exe.slice(0, exe.lastIndexOf('\\')) },
      touchClickPath: extend ? exe : '',
      touchGestures: { ...defaults, path: exe, ...changes }
    }
  }
}

test('library defaults only cover file entries without a per-game choice', () => {
  const one = doc('one', path)
  delete one.launcher.touchGestures
  games.replace([one, doc('two', second, { enabled: false })])
  games.reconcile([
    { pid: 101, path },
    { pid: 102, path: second },
    { pid: 103, path: 'D:\\VN\\Story\\setup.exe' }
  ])
  assert.deepEqual(games.touchClickTargets(), [])
  assert.deepEqual(
    games.touchClickTargets(defaults).map((t) => t.pid),
    [101]
  )
  const custom = doc('one', path, { swipeUp: 'backspace' })
  games.updateKnownGame('one', custom)
  assert.equal(games.touchClickTargets(defaults)[0].swipeUp, 'backspace')
  games.updateKnownGame('one', doc('one', path, { path: second }))
  assert.deepEqual(games.touchClickTargets(defaults), [])
  one.launcher.touchGestures = null
  games.updateKnownGame('one', one)
  assert.equal(games.touchClickTargets(defaults)[0].swipeUp, 'wheelUp')
  one.launcher.kirikiriTouch = 'native'
  games.updateKnownGame('one', one)
  assert.deepEqual(games.touchClickTargets(defaults), [])
  games.reconcile([])
})

test('gestures follow the exact game exe, with independent mappings and tap compatibility', () => {
  games.replace([doc('one', path), doc('two', second, { swipeUp: 'backspace' }, true)])
  games.reconcile([
    { pid: 41, path },
    { pid: 42, path: 'D:\\VN\\Story\\config.exe' },
    { pid: 43, path: second }
  ])
  const before = games.touchClickTargets()
  assert.deepEqual(before, [
    {
      pid: 41,
      path: path.toLowerCase(),
      extendTaps: false,
      swipeUp: 'wheelUp',
      swipeDown: 'off',
      twoFingerTap: 'rightClick'
    },
    {
      pid: 43,
      path: second.toLowerCase(),
      extendTaps: true,
      swipeUp: 'backspace',
      swipeDown: 'off',
      twoFingerTap: 'rightClick'
    }
  ])
  assert.ok(games.sameTouchTargets(before, games.touchClickTargets()))
  for (const change of [
    { swipeUp: 'pageUp' },
    { swipeDown: 'wheelDown' },
    { twoFingerTap: 'escape' },
    { enabled: false }
  ]) {
    games.updateKnownGame('one', doc('one', path, change))
    assert.equal(games.sameTouchTargets(before, games.touchClickTargets()), false)
  }
  games.updateKnownGame('one', doc('one', path, {}, true))
  assert.equal(games.sameTouchTargets(before, games.touchClickTargets()), false)
  games.updateKnownGame('two', doc('two', second, { enabled: false }, true))
  assert.deepEqual(games.touchClickTargets()[1], { pid: 43, path: second.toLowerCase() })
  games.reconcile([])
  assert.deepEqual(games.touchClickTargets(), [])
})

test('changing the library default while games run preserves opt-outs and per-game actions', () => {
  const inherited = doc('one', path, {}, true)
  delete inherited.launcher.touchGestures
  const override = doc('two', second, { twoFingerTap: 'escape' })
  const third = 'C:\\Games\\Third\\Third.exe'
  games.replace([inherited, override, doc('three', third, { enabled: false })])
  games.reconcile([
    { pid: 81, path },
    { pid: 82, path: second },
    { pid: 83, path: third }
  ])
  const before = games.touchClickTargets(defaults)
  const after = games.touchClickTargets({ ...defaults, swipeDown: 'pageDown' })
  assert.deepEqual(
    after.map((entry) => entry.pid),
    [81, 82]
  )
  assert.equal(games.sameTouchTargets(before, after), false)
  assert.equal(after[0].swipeDown, 'pageDown')
  assert.equal(after[0].extendTaps, true)
  assert.deepEqual(after[1], before[1])
  assert.equal(after[1].twoFingerTap, 'escape')
  const tapOnly = { pid: 81, path: path.toLowerCase() }
  for (const profile of [
    undefined,
    { ...defaults, enabled: false },
    { ...defaults, swipeUp: 'unknown' }
  ]) {
    assert.deepEqual(games.touchClickTargets(profile), [tapOnly, before[1]])
  }
  games.updateKnownGame('one', undefined)
  assert.deepEqual(games.touchClickTargets(defaults), [before[1]])
  games.reconcile([])
})

test('a shortcut can use its tracked game EXE without arming a folder, launcher or browser', () => {
  const link = doc('one', 'D:\\VN\\Story\\Launch.lnk')
  const config = link.launcher.fileConfig
  delete link.launcher.touchGestures
  games.replace([link])
  games.reconcile([{ pid: 71, path }])
  assert.deepEqual(games.touchClickTargets(defaults), [])
  config.monitorMode = 'file'
  config.monitorPath = path
  games.updateKnownGame('one', link)
  assert.equal(games.touchClickTargets(defaults)[0].path, path.toLowerCase())
  link.launcher.touchGestures = { ...defaults, path, viaTracker: true, swipeUp: 'pageUp' }
  games.updateKnownGame('one', link)
  assert.equal(games.touchClickTargets()[0].swipeUp, 'pageUp')
  config.monitorPath = second
  games.updateKnownGame('one', link)
  assert.deepEqual(games.touchClickTargets(defaults), [])
  for (const mode of ['url', 'script']) {
    link.launcher.mode = mode
    link.launcher[mode + 'Config'] = { monitorMode: 'file', monitorPath: path }
    delete link.launcher.touchGestures
    games.updateKnownGame('one', link)
    assert.deepEqual(games.touchClickTargets(defaults), [])
    link.launcher.touchGestures = { ...defaults, path, viaTracker: true }
    games.updateKnownGame('one', link)
    assert.equal(games.touchClickTargets()[0].extendTaps, false)
  }
  games.reconcile([])
})

test('never arm gestures from a stale path, invalid mapping or empty gesture set', () => {
  for (const change of [
    { path: second },
    { enabled: 'true' },
    { enabled: false },
    { twoFingerTap: 'off', swipeUp: 'off' },
    { swipeUp: 'Alt+F4' },
    { swipeDown: true },
    { twoFingerTap: undefined }
  ]) {
    games.replace([doc('one', path, change)])
    games.reconcile([{ pid: 44, path }])
    assert.deepEqual(games.touchClickTargets(), [])
    games.updateKnownGame('one', doc('one', path, change, true))
    assert.deepEqual(games.touchClickTargets(), [{ pid: 44, path: path.toLowerCase() }])
  }
  games.reconcile([])
})

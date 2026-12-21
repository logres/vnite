import assert from 'node:assert/strict'
import test from 'node:test'
import * as games from '../src/main/features/monitor/services/gameState.ts'

const exe = 'D:\\Games\\VN\\story.exe'
function game(touchClickPath, path = exe) {
  return {
    _id: 'vn',
    launcher: {
      mode: 'file',
      fileConfig: { path, monitorMode: 'folder', monitorPath: 'D:\\Games\\VN' },
      touchClickPath
    }
  }
}

test('touch clicks are opt-in per game, even with folder monitoring', () => {
  games.replace([game()])
  games.reconcile([
    { pid: 11, path: 'D:/Games/VN/STORY.EXE' },
    { pid: 12, path: 'D:/Games/VN/config.exe' }
  ])
  assert.deepEqual(games.touchClickTargets(), [])
  games.updateKnownGame('vn', game(exe))
  assert.deepEqual(games.touchClickTargets(), [{ pid: 11, path: 'd:\\games\\vn\\story.exe' }])
  games.updateKnownGame('vn', game(''))
  assert.deepEqual(games.touchClickTargets(), [])
  games.reconcile([])
})

test('a different launcher, a shortcut or a stale opt-in cannot take over a running game', () => {
  games.replace([game(exe)])
  games.reconcile([{ pid: 14, path: exe }])
  assert.equal(games.touchClickTargets().length, 1)
  games.updateKnownGame('vn', game(exe, 'D:\\Games\\VN\\new.exe'))
  assert.deepEqual(games.touchClickTargets(), [])
  games.updateKnownGame('vn', game(true, exe))
  assert.deepEqual(games.touchClickTargets(), [])
  games.updateKnownGame('vn', game(exe))
  games.updateKnownGame('vn', {
    ...game(exe),
    launcher: {
      ...game(exe).launcher,
      mode: 'url',
      urlConfig: { monitorPath: exe }
    }
  })
  assert.deepEqual(games.touchClickTargets(), [])
  games.updateKnownGame('vn', game('D:\\Games\\VN\\a.lnk', 'D:\\Games\\VN\\a.lnk'))
  games.reconcile([{ pid: 15, path: 'D:\\Games\\VN\\a.lnk' }])
  assert.deepEqual(games.touchClickTargets(), [])
  games.reconcile([])
})

test('process termination, library changes and independent games retire only their own targets', () => {
  const other = 'C:\\Library\\Another\\story.exe'
  const second = game(other, other)
  second._id = 'vn-2'
  second.launcher.fileConfig.monitorPath = other
  games.replace([game(exe), second])
  games.reconcile([
    { pid: 16, path: exe },
    { pid: 17, path: other }
  ])
  assert.deepEqual(
    games.touchClickTargets().map(({ pid }) => pid),
    [16, 17]
  )
  games.observeProcess({ pid: 17, path: '', status: 'terminated' })
  assert.deepEqual(
    games.touchClickTargets().map(({ pid }) => pid),
    [16]
  )
  games.updateKnownGame('vn')
  assert.deepEqual(games.touchClickTargets(), [])
  games.replace([game(exe)])
  assert.deepEqual(
    games.touchClickTargets().map(({ pid }) => pid),
    [16]
  )
  games.remove('vn', false)
  assert.deepEqual(games.touchClickTargets(), [])
  games.reconcile([])
})

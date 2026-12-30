import assert from 'node:assert/strict'
import test from 'node:test'
import log from 'electron-log/main.js'
import * as games from '../src/main/features/monitor/services/gameState.ts'

test('history without a local file stays quiet while incomplete launchers still warn', (t) => {
  const warn = t.mock.method(log, 'warn', () => undefined)
  const history = {
    _id: 'retained-play-history',
    path: { gamePath: '' },
    launcher: { mode: 'file', fileConfig: { path: '', monitorPath: '' } }
  }
  games.replace([history])
  assert.equal(warn.mock.callCount(), 0)
  games.replace([{ ...history, path: { gamePath: 'D:/Games/novel.exe' } }])
  assert.equal(warn.mock.callCount(), 1)
  assert.match(warn.mock.calls[0].arguments[0], /monitorPath/)
  games.replace([])
})

test('monitoring legacy launcher records only tracks game processes', () => {
  const path = 'D:/Old/Game.exe'
  const doc = {
    _id: 'legacy',
    launcher: {
      mode: 'file',
      fileConfig: { path, monitorPath: path, monitorMode: 'file' },
      get touchClickPath() {
        throw new Error('the monitor must ignore legacy tap settings')
      },
      get touchGestures() {
        throw new Error('the monitor must ignore legacy gesture settings')
      }
    }
  }
  const process = { pid: 17, path }
  try {
    games.replace([doc])
    const [started] = games.reconcile([process])
    assert.equal(started.id, doc._id)
    assert.equal(started.status, 'started')
    games.updateKnownGame(doc._id, doc)
    assert.deepEqual(games.reconcile([process]), [])
    assert.deepEqual(games.observedGameIds(), [doc._id])
    assert.deepEqual(games.reconcile([]), [{ ...started, status: 'terminated' }])
  } finally {
    games.reconcile([])
    games.replace([])
  }
})

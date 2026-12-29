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

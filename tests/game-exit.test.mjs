import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'
import { createExitWatch } from '../src/main/features/monitor/services/gameExit.ts'

test('watch only during Big Picture, coalesce simultaneous exits and close every handle once', async (t) => {
  let enabled = false
  let refreshes = 0
  const opened = []
  const closed = []
  const exited = new Set()
  const watcher = createExitWatch(
    () => enabled,
    () => refreshes++,
    (pid) => {
      opened.push(pid)
      return { exited: () => exited.has(pid), close: () => closed.push(pid) }
    }
  )
  t.after(watcher.stop)
  watcher.add(5)
  assert.deepEqual(opened, [])
  enabled = true
  for (const pid of [0, 5, 6, 5, 8]) watcher.add(pid)
  assert.deepEqual(opened, [5, 6, 8])
  exited.add(5)
  exited.add(6)
  await delay(410)
  assert.equal(refreshes, 1)
  assert.deepEqual(closed, [5, 6])
  enabled = false
  await delay(410)
  watcher.stop()
  assert.deepEqual(closed, [5, 6, 8])
  assert.equal(refreshes, 1)
})

test('early collector events, denied access and failed probes defer to the regular monitor', async (t) => {
  const closed = []
  const watcher = createExitWatch(
    () => true,
    () => assert.fail('no confirmed exit'),
    (pid) => {
      if (pid === 31) return
      if (pid === 32) throw Error('unavailable')
      return {
        exited() {
          throw Error('unknown')
        },
        close() {
          closed.push(pid)
        }
      }
    }
  )
  t.after(watcher.stop)
  for (const pid of [30, 31, 32, 33]) watcher.add(pid)
  watcher.remove(30)
  watcher.remove(30)
  assert.deepEqual(closed, [30])
  await delay(410)
  assert.deepEqual(closed, [30, 33])
})

test(
  'Windows signals the end of a real, hidden child without waiting on the main thread',
  { skip: process.platform !== 'win32' },
  async (t) => {
    const child = spawn(process.execPath, ['-e', 'setTimeout(()=>{},420)'], {
      stdio: 'ignore',
      windowsHide: true
    })
    const ended = once(child, 'exit')
    const events = []
    const watcher = createExitWatch(
      () => true,
      () => events.push(Date.now())
    )
    t.after(watcher.stop)
    watcher.add(child.pid)
    await delay(90)
    assert.deepEqual(events, [])
    await ended
    for (let n = 0; n < 25 && !events.length; n++) await delay(40)
    assert.equal(events.length, 1)
  }
)

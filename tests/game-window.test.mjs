import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import test from 'node:test'
import { resumeGameWindow } from '../src/main/features/monitor/services/gameWindow.ts'

const game = { pid: 11, path: 'd:\\games\\test.exe', isRunning: true }
const main = { handle: 100, pid: 11, area: 1280 * 720, minimized: false, modal: false }

// Native callbacks can appear to succeed and only fail on process teardown.
// Exercise the bridge in a child so we also check its actual exit status.
test(
  'repeated native window queries exit cleanly without focusing any window',
  { skip: process.platform !== 'win32' },
  () => {
    const url = new URL(
      '../src/main/features/monitor/services/windowsGameAccess.ts',
      import.meta.url
    )
    const probe = `
    import { getWindowsGameAccess } from ${JSON.stringify(url.href)}
    const access = getWindowsGameAccess(() => process.execPath)
    for (let i = 0; i < 16; i++) {
      const windows = access.list(new Set([process.pid]))
      if (windows.some(w => w.pid !== process.pid)) throw Error('Incorrect window owner')
    }
  `
    for (let n = 0; n < 4; n++) {
      const result = spawnSync(process.execPath, ['--input-type=module', '-e', probe], {
        windowsHide: true,
        timeout: 15000,
        encoding: 'utf8'
      })
      assert.equal(
        result.status,
        0,
        result.error?.message || result.stderr || 'Native child failed'
      )
    }
  }
)

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- Plain JavaScript fixture.
function desktop(windows, overrides = {}) {
  let front
  return {
    list: () => windows,
    executable: () => 'D:/Games/Test.exe',
    owner: (handle) => windows.find((w) => w.handle === handle)?.pid,
    restore: async () => true,
    activate: (handle) => {
      front = handle
      return true
    },
    foreground: () => front,
    ...overrides
  }
}

test('resume can only select a live game window from the current session', async () => {
  const os = desktop([{ ...main, pid: 22, handle: 220 }, main])
  assert.equal(await resumeGameWindow([game], os), true)
  assert.equal(os.foreground(), 100)
  const empty = desktop([main])
  assert.equal(await resumeGameWindow([], empty), false)
  assert.equal(await resumeGameWindow([{ ...game, isRunning: false }], empty), false)
  assert.equal(empty.foreground(), undefined)
})

test('reused PID, replaced HWND and an unavailable executable all leave the desktop alone', async () => {
  for (const overrides of [
    { executable: () => 'd:\\other\\test.exe' },
    { executable: () => '' },
    { owner: () => 122 },
    { owner: () => undefined }
  ]) {
    const os = desktop([main], overrides)
    assert.equal(await resumeGameWindow([game], os), false)
    assert.equal(os.foreground(), undefined)
  }
})

test('prefer the main game over splash windows but return to a blocking game dialog first', async () => {
  const splash = { ...main, handle: 101, area: 480 * 250 }
  const modal = { ...main, handle: 102, area: 200 * 100, modal: true }
  const regular = desktop([splash, main])
  assert.equal(await resumeGameWindow([game], regular), true)
  assert.equal(regular.foreground(), 100)
  const paused = desktop([splash, main, modal])
  assert.equal(await resumeGameWindow([game], paused), true)
  assert.equal(paused.foreground(), 102)
})

test('a stopped or inaccessible process cannot interrupt another window or trigger a relaunch', async () => {
  const denied = desktop([main], {
    executable: () => {
      throw Error('unavailable')
    }
  })
  assert.equal(await resumeGameWindow([game], denied), false)
  const refused = desktop([{ ...main, minimized: true }], {
    activate: (hwnd) => {
      assert.equal(hwnd, 100)
      return false
    }
  })
  assert.equal(await resumeGameWindow([game], refused), false)
  assert.equal(await resumeGameWindow([game], desktop([])), false)
})

test('a minimized window must actually restore before activation and still belong to that game', async () => {
  const mini = { ...main, minimized: true }
  const stuck = desktop([mini], { restore: async () => false })
  assert.equal(await resumeGameWindow([game], stuck), false)
  assert.equal(stuck.foreground(), undefined)
  const gone = desktop([mini], {
    restore: async () => {
      mini.pid = 400
      return true
    }
  })
  assert.equal(await resumeGameWindow([game], gone), false)
  assert.equal(gone.foreground(), undefined)
  let restored = false
  const ok = desktop([{ ...main, minimized: true }], {
    restore: async () => {
      restored = true
      return true
    }
  })
  assert.equal(await resumeGameWindow([game], ok), true)
  assert.ok(restored)
  assert.equal(ok.foreground(), 100)
})

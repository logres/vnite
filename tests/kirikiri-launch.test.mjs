import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { setTimeout as delay } from 'node:timers/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import {
  inspectKirikiriTouch,
  tryKirikiriLaunch
} from '../src/main/features/launcher/services/kirikiri.ts'

const compiler = path.join(
  process.env.SystemRoot || '',
  'Microsoft.NET',
  'Framework64',
  'v4.0.30319',
  'csc.exe'
)
const skip = process.platform !== 'win32' || !existsSync(compiler)
const engine = 'TVP(KIRIKIRI) Z core / Scripting Platform for Win32'

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- Plain JavaScript fixture.
function fixture(t, product = engine, version = '1.4.0.8') {
  const root = mkdtempSync(path.join(tmpdir(), 'vnite-krz-'))
  t.after(async () => {
    if (
      path.dirname(root) === path.resolve(tmpdir()) &&
      path.basename(root).startsWith('vnite-krz-')
    ) {
      await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 90 })
    }
  })
  const exe = path.join(root, '装 & 置.exe')
  writeFileSync(
    path.join(root, 'game.cs'),
    [
      'using System.Reflection;',
      '[assembly: AssemblyProduct("' + product + '")]',
      '[assembly: AssemblyFileVersion("' + version + '")]',
      'class Game { static void Main(string[] args) { System.IO.File.WriteAllLines("receiving.tmp", args); System.IO.File.Move("receiving.tmp", "received.txt"); } }'
    ].join('\n')
  )
  const build = spawnSync(compiler, ['/nologo', '/target:winexe', '/out:' + exe, 'game.cs'], {
    cwd: root,
    windowsHide: true
  })
  assert.equal(build.status, 0, build.stdout?.toString())
  return { root, exe }
}

test(
  'Windows recognizes only versioned Kirikiri Z files without running them',
  { skip },
  async (t) => {
    const { root, exe } = fixture(t)
    assert.deepEqual(await inspectKirikiriTouch(exe), { version: '1.4.0.8', configured: false })
    assert.equal(existsSync(path.join(root, 'received.txt')), false)
    assert.equal(await inspectKirikiriTouch(fixture(t, 'TVP(KIRIKIRI) 2 core').exe), null)
    assert.equal(await inspectKirikiriTouch(fixture(t, engine, '1.2.0.3').exe), null)
  }
)

test(
  'existing .cf and savedata .cfu touch settings win over auto, even when false or UTF-16',
  { skip },
  async (t) => {
    const { root, exe } = fixture(t)
    const cf = path.join(root, '装 & 置.cf')
    writeFileSync(cf, '; ignoretouch=true\r\nfont=default')
    assert.equal((await inspectKirikiriTouch(exe)).configured, false)
    writeFileSync(cf, '\uFEFF  ignoretouch = "false"\r\n')
    assert.equal((await inspectKirikiriTouch(exe)).configured, true)
    writeFileSync(cf, 'ignoretouch="true"')
    assert.equal((await inspectKirikiriTouch(exe)).configured, true)
    writeFileSync(cf, 'datapath="custom"')
    assert.equal((await inspectKirikiriTouch(exe)).configured, true)
    writeFileSync(cf, '')
    mkdirSync(path.join(root, 'savedata'))
    writeFileSync(
      path.join(root, 'savedata', '装 & 置.cfu'),
      '\uFEFFignoretouch=false\r\n',
      'utf16le'
    )
    assert.equal((await inspectKirikiriTouch(exe)).configured, true)
  }
)

test(
  'a local test game receives a single literal option in its own directory only during a stream',
  { skip },
  async (t) => {
    const { root, exe } = fixture(t)
    const config = { path: exe, args: [] }
    const output = path.join(root, 'received.txt')
    assert.equal(await tryKirikiriLaunch(config, undefined, false), false)
    assert.equal(await tryKirikiriLaunch(config, 'auto', true), true)
    for (let n = 0; n < 100 && !existsSync(output); n++) await delay(30)
    assert.equal(readFileSync(output, 'utf8').trim(), '-ignoretouch=true')
    assert.equal(existsSync(path.join(root, '装 & 置.cf')), false)
    assert.equal(await tryKirikiriLaunch(config, 'auto', false), false)
    assert.deepEqual(config.args, [])
  }
)

test(
  'detection finishing after another launcher started the game must not start another copy',
  { skip },
  async (t) => {
    const { root, exe } = fixture(t)
    const config = { path: exe, args: [] }
    let active = false
    const launched = tryKirikiriLaunch(config, 'mouse', true, () => active)
    active = true
    assert.equal(await launched, false)
    assert.equal(existsSync(path.join(root, 'received.txt')), false)
  }
)

test(
  'custom launches, explicit options, missing files and shortcuts stay on the standard launcher',
  { skip },
  async (t) => {
    const { root, exe } = fixture(t)
    for (const p of [
      exe + '.lnk',
      path.join(root, 'missing.exe'),
      'game.exe',
      'https://example.org/game.exe'
    ]) {
      assert.equal(await tryKirikiriLaunch({ path: p, args: [] }, 'mouse', true), false)
    }
    writeFileSync(path.join(root, '装 & 置.cf'), 'ignoretouch="false"')
    assert.equal(await tryKirikiriLaunch({ path: exe, args: [] }, 'auto', true), false)
    for (const args of [['-ignoretouch=false'], ['-fullscreen=yes']]) {
      assert.equal(await tryKirikiriLaunch({ path: exe, args }, 'mouse', true), false)
    }
    assert.equal(existsSync(path.join(root, 'received.txt')), false)
  }
)

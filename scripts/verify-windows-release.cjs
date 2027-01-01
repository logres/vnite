/* eslint-disable @typescript-eslint/no-require-imports -- This standalone Node check runs as CommonJS. */
const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const { createHash } = require('node:crypto')
const { readFileSync, statSync } = require('node:fs')
const { join } = require('node:path')
const { load } = require('js-yaml')
const asar = require('@electron/asar')
/* eslint-enable @typescript-eslint/no-require-imports */

const [tag, dir = 'dist'] = process.argv.slice(2)
// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- Plain JavaScript.
const yaml = (file) => load(readFileSync(file, 'utf8'))
const config = yaml('electron-builder.yml')
const version = config.extraMetadata.version
assert.match(version, /^\d{2}\.([1-9]|1[0-2])\.(0|[1-9]\d*)$/)
assert.equal(tag, 'v' + version)
assert.equal(config.nsis.perMachine, false)
assert.equal(config.nsis.oneClick, true)
assert.equal(config.nsis.allowElevation, false)
assert.equal(config.nsis.deleteAppDataOnUninstall, false)
const resources = join(dir, 'win-unpacked', 'resources')
for (const feed of [yaml('dev-app-update.yml'), yaml(join(resources, 'app-update.yml'))]) {
  assert.equal(feed.provider, 'github')
  assert.equal(feed.owner, 'logres')
  assert.equal(feed.repo, 'vnite')
}
const archive = join(resources, 'app.asar')
const cli = join(dir, 'win-unpacked', 'vnite-cli.exe')
assert.ok(statSync(cli).size > 0)
// A stale native CLI can be bundled with a fresh renderer. Help is offline
// and does not launch Electron, read a user profile or start a scan.
if (process.platform === 'win32') {
  const help = JSON.parse(
    execFileSync(cli, ['help'], { encoding: 'utf8', timeout: 5000, windowsHide: true })
  )
  assert.equal(help.version, 1)
  assert.equal(help.ok, true)
  const commands = help.data.commands
  for (const name of [
    'status',
    'games',
    'scan',
    'review pending',
    'review done',
    'bgm fill',
    'bgm set',
    'art audit',
    'art preview',
    'art set',
    'art frame'
  ]) {
    assert.ok(
      commands.some((line) => line === name || line.startsWith(name + ' ')),
      'Bundled CLI missing ' + name
    )
  }
  assert.ok(
    commands.some(
      (line) =>
        line.startsWith('art frame ') &&
        line.includes('--sheet') &&
        line.includes('--inset') &&
        line.includes('--token')
    ),
    'Bundled CLI missing art frame --sheet, --inset or --token'
  )
  assert.ok(commands.some((line) => line.startsWith('review done --id ID --token TOKEN')))
  assert.ok(commands.some((line) => line.startsWith('art set ') && line.includes('--token')))
}
assert.equal(JSON.parse(asar.extractFile(archive, 'package.json')).version, version)
for (const file of [
  'monitor/vnite-process-monitor.exe',
  'app.asar.unpacked/resources/moonlight.png',
  'app.asar.unpacked/node_modules/vnite-native/dist/vnite-native.win32-x64-msvc.node',
  'app.asar.unpacked/node_modules/harfbuzzjs/hb-subset.wasm'
]) {
  assert.ok(statSync(join(resources, file)).size > 0)
}
const manifest = yaml(join(dir, 'latest.yml'))
const name = 'vnite-' + version + '-setup.exe'
assert.equal(manifest.version, version)
assert.equal(manifest.path, name)
assert.equal(manifest.files.length, 1)
const [file] = manifest.files
assert.equal(file.url, name)
assert.ok(!file.isAdminRightsRequired && !manifest.isAdminRightsRequired)
const installer = readFileSync(join(dir, name))
assert.equal(file.size, installer.length)
const hash = createHash('sha512').update(installer).digest('base64')
assert.equal(file.sha512, hash)
assert.equal(manifest.sha512, hash)
assert.ok(statSync(join(dir, name + '.blockmap')).size > 0)
console.log('Verified per-user installer, native components and update metadata for', tag)

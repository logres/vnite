import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { compileFunction } from 'node:vm'
import ts from 'typescript'
import PouchDB from 'pouchdb'
import upsert from 'pouchdb-upsert'

// The real adapter and conflict retry matter here. Only the renderer is a stub.
test('only a successful attachment write notifies the UI, and stale writes cannot revive a game', async (t) => {
  const notices = []
  const { outputText } = ts.transpileModule(
    readFileSync(new URL('../src/main/core/database/BaseDBManager.ts', import.meta.url), 'utf8'),
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }
  )
  const modules = {
    pouchdb: { default: PouchDB },
    'pouchdb-upsert': { default: upsert },
    '~/core/ipc': { ipcManager: { send: (key, data) => notices.push([key, data.attachmentId]) } }
  }
  const api = {}
  compileFunction(outputText.replaceAll('import.meta.env', '({})'), ['require', 'exports'])(
    (name) => modules[name] ?? {},
    api
  )
  const manager = api.baseDBManager
  const root = await mkdtemp(path.join(tmpdir(), 'vnite-attachment-'))
  const db = new PouchDB(path.join(root, 'game'), { auto_compaction: true })
  manager.dbInstances.game = db
  t.after(async () => {
    await db.destroy()
    await rm(root, { recursive: true, force: true })
  })
  const name = 'images/cover.webp'
  // eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- JavaScript fixture.
  const write = (value, rev) =>
    manager.putAttachment('game', 'demo', name, Buffer.from(value), 'image/webp', rev)
  await write('existing')
  const doc = await db.get('demo')
  doc.metadata = { name: 'Saved title' }
  await db.put(doc)
  const { _rev } = await db.get('demo')
  const race = await Promise.all([write('new', _rev), write('other', _rev)])
  assert.deepEqual(race.sort(), [false, true])
  const current = await db.get('demo')
  assert.equal(current.metadata.name, 'Saved title')
  const saved = (await db.getAttachment('demo', name)).toString()
  assert.ok(['new', 'other'].includes(saved))
  assert.equal(await write('stale', _rev), false)
  assert.equal((await db.getAttachment('demo', name)).toString(), saved)
  await db.remove(current)
  assert.equal(await write('revived', current._rev), false)
  await assert.rejects(db.get('demo'), (err) => err.status === 404)
  assert.deepEqual(notices, [
    ['db:attachment-changed', name],
    ['db:attachment-changed', name]
  ])
})

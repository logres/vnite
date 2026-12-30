import { randomBytes } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { readFileSync, unlinkSync } from 'node:fs'
import { createServer, type Socket } from 'node:net'
import { join } from 'node:path'

export type Reply =
  | { ok: true; data: unknown }
  | { ok: false; error: { code: string; message: string }; data?: unknown }

// A single, authenticated request per connection. Never forward arbitrary IPC calls.
export async function listenCli(
  localAppData: string,
  execute: (args: string[]) => Promise<Reply>
): Promise<() => void> {
  const folder = join(localAppData, 'vnite')
  const file = join(folder, 'cli-v1.json')
  const token = randomBytes(32).toString('hex')
  const owner = JSON.stringify({ pid: process.pid, token })
  const sockets = new Set<Socket>()
  const server = createServer((socket) => {
    sockets.add(socket)
    socket.on('error', () => socket.destroy())
    socket.once('close', () => sockets.delete(socket))
    socket.setTimeout(5000, () => socket.destroy())
    let line = ''
    socket.setEncoding('utf8')
    socket.on('data', (chunk) => {
      line += chunk
      if (line.length > 128 * 1024) return void socket.destroy()
      if (!line.includes('\n')) return
      socket.removeAllListeners('data')
      socket.setTimeout(0)
      let request
      try {
        request = JSON.parse(line)
      } catch {
        return void socket.destroy()
      }
      if (
        request?.token !== token ||
        !Array.isArray(request.args) ||
        request.args.length > 32 ||
        !request.args.every((arg: unknown) => typeof arg === 'string')
      )
        return void socket.destroy()
      void execute(request.args)
        .then((reply) => {
          socket.setTimeout(5000)
          socket.end(JSON.stringify({ version: 1, ...reply }) + '\n')
        })
        .catch(() => socket.destroy())
    })
  })
  server.maxConnections = 16
  await mkdir(folder, { recursive: true })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen('\\\\.\\pipe\\vnite-cli-v1-' + process.pid, () => {
      server.off('error', reject)
      resolve()
    })
  })
  const close = (): void => {
    server.close()
    for (const socket of sockets) socket.destroy()
    try {
      if (readFileSync(file, 'utf8') === owner) unlinkSync(file)
    } catch {
      // A stale descriptor cannot open a stopped process.
    }
  }
  try {
    server.on('error', close)
    await writeFile(file, owner, { mode: 0o600 })
  } catch (error) {
    close()
    throw error
  }
  return close
}

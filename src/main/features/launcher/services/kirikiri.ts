import type { gameLocalDoc, KirikiriTouchInfo, KirikiriTouchMode } from '@appTypes/models'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import koffi from 'koffi'
import { lstat, readFile } from 'node:fs/promises'
import path from 'node:path'
import { promisify } from 'node:util'

// -ignoretouch was added in Kirikiri Z 1.3.0. Other TVP families and
// earlier builds can use the same executable name.
function supportsTouchOption(version: string): boolean {
  const parts = /^1\.(\d+)\.\d+\.\d+$/.exec(version)
  return !!parts && Number(parts[1]) >= 3
}

export function kirikiriTouchArgument(
  engine: KirikiriTouchInfo | null,
  mode: KirikiriTouchMode | undefined,
  streamed: boolean
): string | undefined {
  if (!engine || !supportsTouchOption(engine.version)) return
  if (mode === 'mouse') return '-ignoretouch=true'
  if (mode === 'native') return '-ignoretouch=false'
  if (streamed && !engine.configured && (mode === 'auto' || mode === undefined))
    return '-ignoretouch=true'
  return undefined
}

interface FileVersionApi {
  size(file: string, handle: null): Promise<number>
  read(file: string, handle: number, length: number, data: unknown): Promise<number>
  query(data: unknown, key: string, pointer: unknown[], count: number[]): number
}

function fileVersionApi(): FileVersionApi {
  const lib = koffi.load(
    path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'version.dll')
  )
  const size = lib.func('uint32 __stdcall GetFileVersionInfoSizeW(const char16_t *, void *)')
  const read = lib.func(
    'int __stdcall GetFileVersionInfoW(const char16_t *, uint32, uint32, void *)'
  )
  const query = lib.func(
    'int __stdcall VerQueryValueW(const void *, const char16_t *, _Out_ void **, _Out_ uint32 *)'
  )
  return {
    size: promisify(size.async) as FileVersionApi['size'],
    read: promisify(read.async) as FileVersionApi['read'],
    query
  }
}

let api: FileVersionApi | undefined

// Read the version resource only. A game can rename its executable and its
// FileDescription. Its product and numeric file version identify the core.
async function kirikiriVersion(file: string): Promise<string | undefined> {
  const { size, read, query } = (api ??= fileVersionApi())
  const length = await size(file, null)
  if (!length || length > 1024 * 1024) return
  const data = koffi.alloc('uint8_t', length)
  if (!(await read(file, 0, length, data))) return

  function value(key: string, width = 1): Buffer {
    const ptr = [null]
    const count = [0]
    if (query(data, key, ptr, count) && ptr[0] && count[0]) {
      // VerQueryValue returns a pointer into the original buffer. Keep all
      // reads inside that buffer, even if a resource is malformed.
      const start = Number(koffi.address(ptr[0]) - koffi.address(data))
      const end = start + count[0] * width
      if (start >= 0 && end <= length)
        return Buffer.from(koffi.decode(data, start, 'uint8_t', end - start))
    }
    return Buffer.alloc(0)
  }

  const fixed = value('\\')
  if (fixed.length < 16 || fixed.readUInt32LE(0) !== 0xfeef04bd) return
  const version = [10, 8, 14, 12].map((at) => fixed.readUInt16LE(at)).join('.')
  if (!supportsTouchOption(version)) return
  const languages = value('\\VarFileInfo\\Translation')
  const hex = (at: number): string => languages.readUInt16LE(at).toString(16).padStart(4, '0')
  for (let i = 0; i + 4 <= Math.min(languages.length, 256); i += 4) {
    const key = '\\StringFileInfo\\' + hex(i) + hex(i + 2) + '\\ProductName'
    const product = value(key, 2).toString('utf16le').split('\0')[0]
    if (/^TVP\(KIRIKIRI\) Z core(?:\s*\/|$)/i.test(product)) return version
  }
  return undefined
}

// Don't override existing engine settings in auto mode. Read nearby options
// only, never follow a data path from a game's config into other directories.
async function configured(file: string): Promise<boolean> {
  const base = path.parse(file)
  for (const name of [
    base.name + '.cf',
    base.name + '.cfu',
    path.join('savedata', base.name + '.cfu')
  ]) {
    try {
      const location = path.join(base.dir, name)
      const info = await lstat(location)
      if (!info.isFile() || info.size > 65536) return true
      const bytes = await readFile(location)
      const text = bytes.toString(bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf16le' : 'utf8')
      if (text.includes('\0') || /^\s*(?:ignoretouch|datapath)(?:\s|=|$)/im.test(text)) return true
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') return true
    }
  }
  return false
}

export async function inspectKirikiriTouch(
  file: string,
  args: readonly string[] = []
): Promise<KirikiriTouchInfo | null> {
  if (!Array.isArray(args) || args.length) return null
  if (process.platform !== 'win32' || !/^[a-z]:[\\/].+\.exe$/i.test(file)) return null
  try {
    const version = await kirikiriVersion(file)
    return version ? { version, configured: await configured(file) } : null
  } catch {
    // Compatibility detection must never block the original launcher.
    return null
  }
}

// Return false to leave the launch to Electron's original shell.openPath.
export async function tryKirikiriLaunch(
  file: gameLocalDoc['launcher']['fileConfig'],
  mode: KirikiriTouchMode | undefined,
  streamed: boolean,
  skip: () => boolean = () => false
): Promise<boolean> {
  if (!streamed && (!mode || mode === 'auto')) return false
  const argument = kirikiriTouchArgument(
    await inspectKirikiriTouch(file.path, file.args),
    mode,
    streamed
  )
  if (!argument || skip()) return false
  try {
    const child = spawn(file.path, [argument], {
      cwd: path.dirname(file.path),
      detached: true,
      stdio: 'ignore',
      shell: false
    })
    await once(child, 'spawn')
    child.unref()
  } catch {
    // No process started. Fall back to Windows' normal open action.
    return false
  }
  return true
}

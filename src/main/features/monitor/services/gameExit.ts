import koffi from 'koffi'

interface Signal {
  exited(): boolean
  close(): void
}
type OpenSignal = (pid: number) => Signal | undefined

function processSignals(): OpenSignal {
  const kernel = koffi.load('kernel32.dll')
  const open = kernel.func('size_t __stdcall OpenProcess(uint32, int, uint32)')
  const wait = kernel.func('uint32 __stdcall WaitForSingleObject(size_t, uint32)')
  const close = kernel.func('int __stdcall CloseHandle(size_t)')
  return (pid) => {
    const handle = open(0x00100000, 0, pid) // SYNCHRONIZE only
    if (!handle) return
    return {
      exited() {
        const status = wait(handle, 0) // Never block Electron's main thread.
        if (status === 0x102) return false // WAIT_TIMEOUT
        if (status !== 0) throw new Error('Unknown process state')
        return true
      },
      close() {
        close(handle)
      }
    }
  }
}

let openSignal: OpenSignal | undefined
function openWindowsSignal(pid: number): Signal | undefined {
  if (process.platform !== 'win32') return
  openSignal ??= processSignals()
  return openSignal(pid)
}

interface ExitWatch {
  add(pid: number): void
  remove(pid: number): void
  stop(): void
}

// Normal collection scans all processes every five seconds. While the game
// covers Big Picture, check only its known handles and ask the collector for
// one early snapshot on exit. It still owns process matching and session end.
export function createExitWatch(
  enabled: () => boolean,
  refresh: () => void,
  open: OpenSignal = openWindowsSignal
): ExitWatch {
  const signals = new Map<number, Signal>()
  let timer: ReturnType<typeof setInterval> | undefined
  function remove(pid: number): void {
    const signal = signals.get(pid)
    if (!signal) return
    signals.delete(pid)
    if (!signals.size) {
      clearInterval(timer)
      timer = undefined
    }
    signal.close()
  }
  function stop(): void {
    for (const pid of signals.keys()) remove(pid)
  }
  function check(): void {
    if (!enabled()) return stop()
    let changed = false
    for (const [pid, signal] of signals) {
      try {
        if (!signal.exited()) continue
        changed = true
      } catch {
        // An invalid handle isn't proof of exit. Fall back to collection.
      }
      remove(pid)
    }
    if (changed) refresh()
  }
  return {
    add(pid) {
      if (!Number.isInteger(pid) || pid <= 0 || signals.has(pid) || !enabled()) return
      try {
        const signal = open(pid)
        if (!signal) return
        signals.set(pid, signal)
        timer ??= setInterval(check, 200).unref()
      } catch {
        // Native waits are optional. Leave the existing collector running.
      }
    },
    remove,
    stop
  }
}

import koffi from 'koffi'
import { getProcessWindows } from 'vnite-native'
import { setTimeout as delay } from 'node:timers/promises'
import type { GameWindow, WindowAccess } from './gameWindow'

// get-windows filters out captionless windows. Most fullscreen games have
// no caption. Enumerate on demand and never fetch titles from other apps.
function desktopWindows(): Omit<WindowAccess, 'executable'> {
  const user = koffi.load('user32.dll')
  const dwm = koffi.load('dwmapi.dll')
  const windowOwner = user.func('uint32 __stdcall GetWindowThreadProcessId(size_t, _Out_ uint32 *)')
  const visible = user.func('int __stdcall IsWindowVisible(size_t)')
  const enabled = user.func('int __stdcall IsWindowEnabled(size_t)')
  const hung = user.func('int __stdcall IsHungAppWindow(size_t)')
  const iconic = user.func('int __stdcall IsIconic(size_t)')
  const getWindow = user.func('size_t __stdcall GetWindow(size_t, uint32)')
  const style = user.func('int __stdcall GetWindowLongW(size_t, int)')
  const client = user.func('int __stdcall GetClientRect(size_t, void *)')
  const attribute = dwm.func('int __stdcall DwmGetWindowAttribute(size_t, uint32, void *, uint32)')
  const show = user.func('int __stdcall ShowWindowAsync(size_t, int)')
  const current = user.func('size_t __stdcall GetForegroundWindow()')
  const foreground = user.func('int __stdcall SetForegroundWindow(size_t)')

  function owner(hwnd: number): number | undefined {
    const pid = [0]
    return windowOwner(hwnd, pid) ? pid[0] : undefined
  }

  return {
    owner,
    list(pids) {
      const result: GameWindow[] = []
      const rect = Buffer.alloc(16)
      const cloaked = Buffer.alloc(4)
      for (const hwnd of getProcessWindows([...pids])) {
        const pid = owner(hwnd)
        if (!pid || !pids.has(pid) || !visible(hwnd) || !enabled(hwnd) || hung(hwnd)) continue
        // GWL_EXSTYLE, WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE, DWMWA_CLOAKED.
        if (style(hwnd, -20) & (0x80 | 0x08000000)) continue
        if (attribute(hwnd, 14, cloaked, 4) === 0 && cloaked.readUInt32LE()) continue
        if (!client(hwnd, rect)) continue
        const width = rect.readInt32LE(8)
        const height = rect.readInt32LE(12)
        const minimized = !!iconic(hwnd)
        const parent = getWindow(hwnd, 4) // GW_OWNER
        const modal = !!parent && owner(parent) === pid && !enabled(parent)
        if (!minimized && !modal && (width < 160 || height < 90)) continue
        result.push({ handle: hwnd, pid, area: width * height, modal, minimized })
      }
      return result
    },
    async restore(hwnd) {
      if (!show(hwnd, 9)) return false // SW_RESTORE is asynchronous.
      for (let i = 0; i < 24 && iconic(hwnd); i++) await delay(16)
      return !!visible(hwnd) && !iconic(hwnd)
    },
    activate(hwnd) {
      if (current() === hwnd) return true
      // Do not steal focus back if the user switched away while restoring.
      if (owner(current()) !== process.pid) return false
      return !!foreground(hwnd)
    }
  }
}

let windows: ReturnType<typeof desktopWindows> | undefined

export function getWindowsGameAccess(executable: WindowAccess['executable']): WindowAccess {
  return { ...(windows ??= desktopWindows()), executable }
}

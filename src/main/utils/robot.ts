import koffi from 'koffi'
import log from 'electron-log/main'

// Loading user32.dll
const user32 = koffi.load('user32.dll')

// Defining the Windows API Interface
const keybd_event = user32.func(
  'void keybd_event(uint8 bVk, uint8 bScan, uint32 dwFlags, size_t dwExtraInfo)'
)

const foregroundWindow = user32.func('size_t GetForegroundWindow()')
const windowOwner = user32.func('uint32 GetWindowThreadProcessId(size_t hwnd, _Out_ uint32 *pid)')
const getClientRect = user32.func('int GetClientRect(size_t hwnd, void *rect)')
const isWindowVisible = user32.func('int IsWindowVisible(size_t hwnd)')
const isIconic = user32.func('int IsIconic(size_t hwnd)')
const isHung = user32.func('int IsHungAppWindow(size_t hwnd)')

export function foregroundGameCandidate(): { hwnd: number; pid: number } {
  const hwnd = Number(foregroundWindow())
  const pid = [0]
  const rect = Buffer.alloc(16)
  if (
    !hwnd ||
    !isWindowVisible(hwnd) ||
    isIconic(hwnd) ||
    isHung(hwnd) ||
    !getClientRect(hwnd, rect) ||
    rect.readInt32LE(8) < 480 ||
    rect.readInt32LE(12) < 320 ||
    !windowOwner(hwnd, pid)
  )
    return { hwnd: 0, pid: 0 }
  return { hwnd, pid: pid[0] }
}

// Virtual keycode constants
const VK_CODES = {
  // modifier key
  win: 0x5b, // VK_LWIN
  ctrl: 0x11, // VK_CONTROL
  alt: 0x12, // VK_ALT
  shift: 0x10, // VK_SHIFT

  // special key
  esc: 0x1b, // VK_ESCAPE
  return: 0x0d, // VK_RETURN
  del: 0x2e, // VK_DELETE
  up: 0x26, // VK_UP
  down: 0x28, // VK_DOWN
  left: 0x25, // VK_LEFT
  right: 0x27, // VK_RIGHT
  space: 0x20, // VK_SPACE
  tab: 0x09, // VK_TAB
  backspace: 0x08, // VK_BACK

  // Numeric keys (0-9)
  ...Object.fromEntries([...Array(10)].map((_, i) => [i.toString(), 0x30 + i])),

  // Alphabetic keys (A-Z)
  ...Object.fromEntries(
    [...Array(26)].map((_, i) => [
      String.fromCharCode(97 + i), // a-z
      0x41 + i // VK_A through VK_Z
    ])
  )
} as const

// Key event flag
const KEYEVENTF_KEYUP = 0x0002

export function simulateHotkey(hotkey: string): void {
  try {
    const keys = hotkey.split('+').map((k) => k.trim().toLowerCase())

    // Verify that all key names are valid
    const invalidKey = keys.find((key) => !(key in VK_CODES))
    if (invalidKey) {
      throw new Error(`Invalid key name: ${invalidKey}`)
    }

    // Get virtual keycodes for all keys
    const vkCodes = keys.map((key) => VK_CODES[key as keyof typeof VK_CODES])

    // Press all keys in sequence
    vkCodes.forEach((vkCode) => {
      keybd_event(vkCode, 0, 0, 0)
    })

    // Release all keys in reverse order
    vkCodes.reverse().forEach((vkCode) => {
      keybd_event(vkCode, 0, KEYEVENTF_KEYUP, 0)
    })

    log.info('[Utils] Simulate key:', {
      keys,
      originalHotkey: hotkey
    })
  } catch (error) {
    log.error('[Utils] Failed to simulate keystrokes:', {
      error,
      hotkey,
      stack: error instanceof Error ? error.stack : undefined
    })
    throw error
  }
}

export function toggleKey(key: string, isDown: boolean): void {
  try {
    if (!(key.toLowerCase() in VK_CODES)) {
      throw new Error(`Invalid key name: ${key}`)
    }
    const vkCode = VK_CODES[key.toLowerCase() as keyof typeof VK_CODES]
    keybd_event(vkCode, 0, isDown ? 0 : KEYEVENTF_KEYUP, 0)
  } catch (error) {
    console.error('Failed to toggle key state:', error)
    throw error
  }
}

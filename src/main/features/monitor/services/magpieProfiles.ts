import { win32 as path } from 'path'
import fs from 'fs'

interface Profile {
  packaged?: boolean
  autoScale?: number
  pathRule?: string
}

// Magpie v0.13 uses v5 settings. Its own matcher also checks the window
// class. Do not race it with a toggle while a bootstrapper has focus.
export function usesAutoScale(
  profiles: Profile[],
  processPath: string,
  folderMonitor: boolean
): boolean {
  const executable = path.normalize(processPath).toLowerCase()
  return profiles.some((p) => {
    if (!p || p.packaged || !p.autoScale || typeof p.pathRule !== 'string') return false
    const target = path.normalize(p.pathRule).toLowerCase()
    return (
      target === executable || (folderMonitor && path.dirname(target) === path.dirname(executable))
    )
  })
}

export async function readMagpieProfiles(exe: string): Promise<Profile[]> {
  const local = process.env.LOCALAPPDATA
  const files = [path.join(path.dirname(exe), 'config', 'config.json')]
  if (local) files.push(path.join(local, 'Magpie', 'config', 'v5', 'config.json'))
  for (const file of files) {
    try {
      const content = await fs.promises.readFile(file, 'utf8')
      const config = JSON.parse(content.replace(/^\uFEFF/, ''))
      if (Array.isArray(config?.profiles)) return config.profiles
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    }
  }
  return []
}

export function stableForeground(eligible: (pid: number) => boolean) {
  let windowId = 0,
    owner = 0,
    since = 0
  return (hwnd: number, pid: number, now: number): boolean => {
    if (!hwnd || !pid || !eligible(pid)) {
      windowId = 0
      return false
    }
    if (hwnd !== windowId || owner !== pid) {
      windowId = hwnd
      owner = pid
      since = now
      return false
    }
    return now - since >= 1500
  }
}

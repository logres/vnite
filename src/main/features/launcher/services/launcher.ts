import { spawn } from 'child_process'
import { GameDBManager } from '~/core/database'
import { shell } from 'electron'
import { startMonitor } from '~/features/monitor'
import { tryKirikiriLaunch } from './kirikiri'

export async function fileLauncher(
  gameId: string,
  streamed: boolean,
  skip: () => boolean
): Promise<boolean> {
  try {
    const { fileConfig, kirikiriTouch } = await GameDBManager.getGameLocalValue(gameId, 'launcher')
    if (!(await tryKirikiriLaunch(fileConfig, kirikiriTouch, streamed, skip))) {
      if (skip()) return false
      const errorMessage = await shell.openPath(fileConfig.path)
      if (errorMessage) throw new Error(errorMessage)
    }

    // Startup Monitor
    await startMonitor(gameId)
    return true
  } catch (error) {
    console.error(`Error in fileLauncher for game ${gameId}:`, error)
    throw error
  }
}

export async function urlLauncher(gameId: string, skip: () => boolean): Promise<boolean> {
  try {
    const urlConfig = await GameDBManager.getGameLocalValue(gameId, 'launcher.urlConfig')
    if (skip()) return false

    if (!urlConfig || !urlConfig.url) {
      throw new Error(`Invalid URL configuration for game ${gameId}`)
    }

    const args = urlConfig.browserPath
      ? ['""', urlConfig.browserPath, urlConfig.url] // Use the specified browser
      : ['""', urlConfig.url] // Use the default browser

    const launcher = spawn('start', args, {
      shell: true,
      detached: true,
      stdio: 'ignore'
    })

    launcher.on('error', (err) => {
      console.error(`Failed to launch URL for game ${gameId}:`, err)
      throw err
    })

    launcher.unref()

    // Startup Monitor
    await startMonitor(gameId)
    return true
  } catch (err) {
    console.error(`Error in urlLauncher for game ${gameId}:`, err)
    throw err
  }
}

export async function scriptLauncher(gameId: string, skip: () => boolean): Promise<boolean> {
  try {
    const scriptConfig = await GameDBManager.getGameLocalValue(gameId, 'launcher.scriptConfig')
    if (skip()) return false

    if (!scriptConfig || !scriptConfig.command || !Array.isArray(scriptConfig.command)) {
      throw new Error(`Invalid script configuration for game ${gameId}`)
    }

    // Building command strings
    const commands = [
      '/c',
      'chcp 65001',
      scriptConfig.workingDirectory ? `cd /d "${scriptConfig.workingDirectory}"` : null,
      ...scriptConfig.command,
      'pause'
    ]
      .filter(Boolean)
      .join(' && ')

    const launcher = spawn('start', ['cmd.exe', commands], {
      shell: true,
      detached: true,
      stdio: 'ignore'
    })

    launcher.on('error', (err) => {
      console.error(`Failed to launch script for game ${gameId}:`, err)
      throw err
    })

    launcher.unref()

    // Startup Monitor
    await startMonitor(gameId)
    return true
  } catch (err) {
    console.error(`Error in scriptLauncher for game ${gameId}:`, err)
    throw err
  }
}

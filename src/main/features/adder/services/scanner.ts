import { OverallScanProgress, ScannerProgress } from '@appTypes/utils'
import log from 'electron-log/main'
import { EventEmitter } from 'events'
import * as path from 'path'
import { ConfigDBManager, GameDBManager } from '~/core/database'
import { eventBus } from '~/core/events'
import { ipcManager } from '~/core/ipc'
import { scraperManager } from '~/features/scraper'
import { isGamesLoaded } from '~/index'
import {
  gamePathLookup,
  getGameEntityFoldersByHierarchyLevel,
  getGameFolders,
  inferRootPath,
  isPathWithinRoot,
  pathKey
} from '~/utils'
import { addGameToDB } from './adder'

// Scanner configuration type
interface ScannerConfig {
  path: string
  dataSource: 'steam' | 'vndb' | 'bangumi' | 'ymgal' | 'igdb' | 'dlsite' | string
  targetCollection: string
  scanMode?: 'auto' | 'hierarchy'
  hierarchyLevel?: number
  // Backward compatibility for old configs
  depth?: number
  deepth?: number
  normalizeFolderName?: boolean
}

// Global scanner configuration
interface GlobalScannerConfig {
  interval: number
  ignoreList: string[]
  list: {
    [key: string]: ScannerConfig
  }
}

type FolderMatch = {
  scannerId: string
  dirPath: string
  dataSource: string
  dataSourceId: string
  scanRoot?: string
  signal?: AbortSignal
}
type ImportResult = { id: string; added: boolean }

function emptyScan(): OverallScanProgress {
  return {
    status: 'idle',
    currentScannerId: '',
    processedScanners: 0,
    totalScanners: 0,
    scannersToProcess: [],
    scannedGames: 0,
    gamesAdded: 0,
    scannerProgresses: {}
  }
}

export class GameScanner extends EventEmitter {
  private scanProgress = emptyScan()
  private scanController?: AbortController
  private readonly pendingImports = new Map<string, Promise<ImportResult>>()
  private globalScanTimer: NodeJS.Timeout | null = null
  private lastScanTime: number = 0
  private autoStartPeriodicScan: boolean = true
  private countedGameIds: Set<string> = new Set()

  constructor() {
    super()
    this.setupIPC()
  }

  private setupIPC(): void {
    // Start scanning all game directories
    ipcManager.handle('scanner:scan-all', async () => {
      await this.startScan()
      return this.scanProgress
    })

    // Start scanning a specific game directory
    ipcManager.handle('scanner:scan-scanner', async (_, scannerId: string) => {
      await this.scanSpecificScanner(scannerId)
      return this.scanProgress
    })

    // Stop scanning
    ipcManager.handle('scanner:stop-scan', () => {
      this.stopScan()
      return this.scanProgress
    })

    // Get current scan progress
    ipcManager.handle('scanner:get-progress', () => {
      return this.scanProgress
    })

    // Fix failed folder
    ipcManager.handle(
      'scanner:fix-folder',
      async (_, folderPath: string, gameId: string, dataSource: string) => {
        await this.fixFailedFolder(folderPath, gameId, dataSource)
        return this.scanProgress
      }
    )

    // Start periodic scan
    ipcManager.handle('scanner:start-periodic-scan', async () => {
      await this.startPeriodicScan()
      return this.getPeriodicScanStatus()
    })

    // Stop periodic scan
    ipcManager.handle('scanner:stop-periodic-scan', () => {
      this.stopPeriodicScan()
      return this.getPeriodicScanStatus()
    })

    // Get periodic scan status
    ipcManager.handle('scanner:get-periodic-scan-status', () => {
      return this.getPeriodicScanStatus()
    })

    // Add method to get progress on demand
    ipcManager.handle('scanner:request-progress', () => {
      return { ...this.scanProgress }
    })

    // Add method to ignore failed folder
    ipcManager.handle(
      'scanner:ignore-failed-folder',
      (_, scannerId: string, folderPath: string) => {
        this.ignoreFailedFolder(scannerId, folderPath)
        return this.scanProgress
      }
    )
  }

  private async getGlobalScannerConfig(): Promise<GlobalScannerConfig> {
    const scannerConfig = await ConfigDBManager.getConfigLocalValue('game.scanner')
    if (!scannerConfig) {
      throw new Error('Scanner configuration does not exist')
    }
    return scannerConfig as GlobalScannerConfig
  }

  public startScan(): Promise<void> {
    return this.runScan()
  }

  public scanSpecificScanner(scannerId: string): Promise<void> {
    return this.runScan(scannerId)
  }

  private async runScan(onlyId?: string): Promise<void> {
    if (this.scanProgress.status === 'scanning') return
    this.scanController = new AbortController()
    const { signal } = this.scanController
    const started = Date.now()
    const progress = emptyScan()
    progress.status = 'scanning'
    this.scanProgress = progress
    this.countedGameIds.clear()

    try {
      if (!isGamesLoaded()) {
        throw new Error('Game data is still loading, please wait and try again')
      }
      const config = await this.getGlobalScannerConfig()
      if (signal.aborted) return
      const list = config.list ?? {}
      const ids = onlyId === undefined ? Object.keys(list) : [onlyId]
      if (!ids.length) {
        progress.status = 'idle'
        return
      }
      for (const id of ids) {
        if (!Object.hasOwn(list, id)) throw new Error('Specified scanner not found')
        progress.scannerProgresses[id] = {
          status: 'idle',
          processedFolders: 0,
          totalFolders: 0,
          currentFolder: '',
          foldersToProcess: [],
          failedFolders: [],
          scannedGames: 0
        }
      }
      progress.totalScanners = ids.length
      progress.scannersToProcess = ids
      ipcManager.send('scanner:scan-start', { ...progress })
      const scannerId = onlyId ?? 'all'
      eventBus.emit(
        'scanner:started',
        {
          scannerId,
          scannerPath: onlyId === undefined ? '' : list[onlyId].path,
          totalScanners: ids.length
        },
        { source: 'game-scanner' }
      )

      // Build one snapshot for the common case. Recheck misses against live
      // records, including games just imported from another folder in this run.
      const findGame = gamePathLookup(Object.values(await GameDBManager.getAllGamesLocal()))
      for (const id of ids) {
        if (signal.aborted) return
        await this.scanDirectory({ ...list[id], id }, config.ignoreList, signal, findGame)
        if (signal.aborted) return
        progress.processedScanners++
      }

      const finished = Date.now()
      if (onlyId === undefined) this.lastScanTime = finished
      progress.status = 'completed'
      const results = Object.values(progress.scannerProgresses)
      ipcManager.send('scanner:scan-completed', { ...progress })
      eventBus.emit(
        'scanner:completed',
        {
          scannerId,
          scannedGames: progress.scannedGames,
          gamesAdded: progress.gamesAdded,
          duration: Math.max(0, finished - started),
          failedFolders: results.reduce((n, item) => n + item.failedFolders.length, 0),
          totalProcessed: results.reduce((n, item) => n + item.processedFolders, 0)
        },
        { source: 'game-scanner' }
      )
    } catch (error) {
      if (signal.aborted) return
      progress.status = 'error'
      progress.errorMessage = error instanceof Error ? error.message : String(error)
      ipcManager.send('scanner:scan-error', { ...progress })
    }
  }

  private async folders(
    scanner: ScannerConfig,
    ignoreList: string[]
  ): Promise<{ name: string; dirPath: string }[]> {
    const legacy = scanner.depth ?? scanner.deepth ?? 1
    const level = scanner.hierarchyLevel ?? legacy - 1
    const folders =
      scanner.scanMode === 'hierarchy'
        ? await getGameEntityFoldersByHierarchyLevel(scanner.path, level)
        : await getGameFolders(scanner.path)
    return this.applyIgnoreList(folders, ignoreList)
  }

  // Do not enter the progress state machine, contact providers or start imports.
  public async previewScan(
    config: Pick<GlobalScannerConfig, 'list' | 'ignoreList'>,
    onlyId?: string
  ): Promise<{ known: number; pending: { scannerId: string; path: string }[] }> {
    const findGame = gamePathLookup(Object.values(await GameDBManager.getAllGamesLocal()))
    const seen = new Set<string>()
    const known = new Set<string>()
    const pending: { scannerId: string; path: string }[] = []
    for (const [scannerId, scanner] of Object.entries(config.list)) {
      if (onlyId !== undefined && scannerId !== onlyId) continue
      for (const { dirPath } of await this.folders(scanner, config.ignoreList)) {
        const key = pathKey(dirPath)
        if (seen.has(key)) continue
        seen.add(key)
        const id = findGame(dirPath)
        if (id) known.add(id)
        else pending.push({ scannerId, path: dirPath })
      }
    }
    return { known: known.size, pending }
  }

  /**
   * Scan a single directory
   */
  private async scanDirectory(
    scanner: ScannerConfig & { id: string },
    ignoreList: string[],
    signal: AbortSignal,
    findGame: (folder: string) => string | null
  ): Promise<void> {
    const scannerId = scanner.id
    const scannerPath = scanner.path
    this.scanProgress.currentScannerId = scannerId
    log.info(`[Scanner] Start scanning directory: ${scannerPath}`)

    // Get scanner progress object
    const scannerProgress = this.scanProgress.scannerProgresses[scannerId]
    scannerProgress.status = 'scanning'
    ipcManager.send('scanner:scan-progress', { ...this.scanProgress })
    try {
      const foldersToScan = await this.folders(scanner, ignoreList)
      if (signal.aborted) return

      // Update progress info
      scannerProgress.foldersToProcess = foldersToScan.map((f) => f.dirPath)
      scannerProgress.totalFolders = foldersToScan.length
      let nextUpdate = 0
      for (const folder of foldersToScan) {
        scannerProgress.currentFolder = folder.dirPath
        // Full progress includes every folder path. Yield and publish at most
        // once per frame of the progress bar, even on a large, fully local scan.
        const now = Date.now()
        if (now >= nextUpdate) {
          if (nextUpdate) await new Promise<void>((resolve) => setImmediate(resolve))
          if (signal.aborted) return
          nextUpdate = now + 80
          ipcManager.send('scanner:scan-progress', { ...this.scanProgress })
        }
        await this.processFolder(scanner, folder, signal, findGame(folder.dirPath))
        if (signal.aborted) return
        scannerProgress.processedFolders++
        scannerProgress.currentFolder = ''
      }

      scannerProgress.status = 'completed'
    } catch (error) {
      if (signal.aborted) return
      log.error(`[Scanner] Error scanning directory ${scannerPath}:`, error)
      scannerProgress.status = 'error'
      scannerProgress.errorMessage = error instanceof Error ? error.message : String(error)
      throw error
    }
  }

  /**
   * Process a single folder
   */
  private async processFolder(
    scanner: ScannerConfig & { id: string },
    folder: { name: string; dirPath: string },
    signal: AbortSignal,
    knownId: string | null
  ): Promise<void> {
    const { dataSource, id: scannerId, normalizeFolderName } = scanner
    const scannerProgress = this.scanProgress.scannerProgresses[scannerId]

    try {
      // A stopped scan may already be committing this folder. Reuse a completed
      // write, or retry if it was cancelled before anything was persisted.
      const pending = !knownId && this.pendingImports.get(pathKey(folder.dirPath))
      const prior = pending ? await pending.catch(() => null) : null
      if (signal.aborted) return
      const existing =
        knownId ?? prior?.id ?? (await GameDBManager.findExistingGameIdByPath(folder.dirPath))
      if (signal.aborted) return
      if (existing) {
        this.countGame(scannerProgress, { id: existing, added: false })
        return
      }

      const rootPath = inferRootPath(folder.dirPath)
      let searchName =
        rootPath && rootPath !== folder.dirPath ? path.basename(rootPath) : folder.name
      if (normalizeFolderName) searchName = this.normalizeFolderName(searchName)
      const results = await scraperManager.searchGames(dataSource, searchName, folder.dirPath)
      if (signal.aborted) return
      if (!results?.length) throw new Error(`No games found matching "${folder.name}"`)

      const result = await this.importFolder({
        scannerId,
        dataSource,
        dataSourceId: results[0].id,
        dirPath: folder.dirPath,
        scanRoot: scanner.path,
        signal
      })
      if (signal.aborted) return
      this.countGame(scannerProgress, result)
      await this.cleanDuplicateFailedFolders(result.id, scannerProgress)
    } catch (error) {
      if (signal.aborted) return
      // Record failed folder
      scannerProgress.failedFolders.push({
        path: folder.dirPath,
        name: folder.name,
        error: error instanceof Error ? error.message : String(error),
        dataSource
      })
      ipcManager.send('scanner:scan-folder-error', { ...this.scanProgress })
    }
  }

  private normalizeFolderName(name: string): string {
    if (!name) return ''
    const normalized = name
      // 1. Remove content within brackets
      .replace(/[[(（【].*?[\])）】]/g, ' ')
      // 2. Replace special characters with spaces
      .replace(/[_\-!！~～.·•★☆※#@^$%&+=|\\/:;"'<>,?]/g, ' ')
      // 3. Clean up multiple spaces
      .replace(/\s+/g, ' ')
      // 4. Trim
      .trim()

    return normalized.length > 0 ? normalized : name
  }

  private applyIgnoreList(
    folders: { name: string; dirPath: string }[],
    ignoreList: string[]
  ): { name: string; dirPath: string }[] {
    if (!ignoreList || ignoreList.length === 0) {
      return folders
    }

    // Normalize and de-duplicate ignore patterns
    const normalizedIgnore = Array.from(
      new Set(
        ignoreList
          .map((p) => p.trim())
          .filter((p) => p.length > 0)
          // Normalize path separators to forward slashes for consistent matching
          .map((p) => p.replace(/\\/g, '/'))
      )
    ).sort()

    // Build regex list (best-effort: invalid patterns are skipped)
    const regexList: RegExp[] = []
    for (const pattern of normalizedIgnore) {
      try {
        regexList.push(new RegExp(pattern, 'i'))
      } catch (_e) {
        // Skip invalid regex, it will still be handled by literal rules below if applicable
      }
    }

    // Split into path-based and name-based literal rules
    const pathIgnores = normalizedIgnore
      .filter((p) => p.includes('/'))
      .map((p) => p.replace(/\/+$/, '').toLowerCase())
    const nameIgnores = normalizedIgnore.filter((p) => !p.includes('/')).map((p) => p.toLowerCase())

    // Filter out folders matching ignore patterns
    return folders.filter((folder) => {
      const folderNameLower = folder.name.toLowerCase()
      const normalizedDirPath = path
        .normalize(folder.dirPath)
        .replace(/\\/g, '/')
        .replace(/\/+$/, '')
      const normalizedDirPathLower = normalizedDirPath.toLowerCase()

      // 0) Regex-based ignore: match against name or full path
      for (const rx of regexList) {
        if (rx.test(folder.name) || rx.test(normalizedDirPath)) return false
      }

      // 1) Name-based ignore: exact match on folder name (case-insensitive)
      if (nameIgnores.includes(folderNameLower)) return false

      // 2) Path-based ignore: ignore the directory itself and all its descendants
      for (const ig of pathIgnores) {
        if (normalizedDirPathLower === ig || normalizedDirPathLower.startsWith(ig + '/')) {
          return false
        }
      }

      return true
    })
  }

  public stopScan(): void {
    if (this.scanProgress.status === 'scanning') {
      log.info('[Scanner] Stopping scan')

      this.scanController?.abort()
      this.scanProgress = emptyScan()
      this.countedGameIds.clear()
      ipcManager.send('scanner:scan-stopped', { ...this.scanProgress })
    }
  }

  private countGame(scanner: ScannerProgress, result: ImportResult): void {
    if (this.countedGameIds.has(result.id)) return
    this.countedGameIds.add(result.id)
    scanner.scannedGames++
    this.scanProgress.scannedGames++
    if (result.added) this.scanProgress.gamesAdded++
  }

  // Repeated fix clicks and a concurrent rescan must share a single import.
  private importFolder(match: FolderMatch): Promise<ImportResult> {
    const key = pathKey(match.dirPath)
    const pending = this.pendingImports.get(key)
    if (pending) return pending

    const request = this.addMatchedGame(match).finally(() => this.pendingImports.delete(key))
    this.pendingImports.set(key, request)
    return request
  }

  private async addMatchedGame({
    scannerId,
    dirPath,
    dataSource,
    dataSourceId,
    scanRoot,
    signal
  }: FolderMatch): Promise<ImportResult> {
    // A folder can have been added manually while a search or repair was open.
    const existing = await GameDBManager.findExistingGameIdByPath(dirPath)
    signal?.throwIfAborted()
    if (existing) return { id: existing, added: false }

    const list = await ConfigDBManager.getConfigLocalValue('game.scanner.list')
    signal?.throwIfAborted()
    const config = list[scannerId]
    let targetCollection = config?.targetCollection || undefined
    if (targetCollection === 'none') targetCollection = undefined
    if (targetCollection && !(await GameDBManager.checkCollectionExists(targetCollection))) {
      signal?.throwIfAborted()
      targetCollection = undefined
      await ConfigDBManager.setConfigLocalValue('game.scanner.list', {
        ...list,
        [scannerId]: { ...config, targetCollection: '' }
      })
    }
    signal?.throwIfAborted()
    const upscaleScale = config?.upscaleScale ?? -1
    const id = await addGameToDB({
      dataSource,
      dataSourceId,
      dirPath,
      targetCollection,
      scanRoot: scanRoot ?? config?.path,
      upscaleEnabled: upscaleScale < 0 ? undefined : upscaleScale > 0,
      upscaleOptionsOverride: upscaleScale > 0 ? { scale: upscaleScale } : undefined,
      signal
    })
    return { id, added: true }
  }

  public async fixFailedFolder(
    folderPath: string,
    gameId: string,
    dataSource: string
  ): Promise<void> {
    const progress = this.scanProgress
    const scannerId = Object.keys(progress.scannerProgresses).find((id) =>
      progress.scannerProgresses[id].failedFolders.some((folder) => folder.path === folderPath)
    )
    if (!scannerId) throw new Error('Failed folder not found')

    const scanner = progress.scannerProgresses[scannerId]
    const result = await this.importFolder({
      scannerId,
      dirPath: folderPath,
      dataSource,
      dataSourceId: gameId
    })
    // Another repair may have removed this entry or a new scan may have started.
    const index = scanner.failedFolders.findIndex((folder) => folder.path === folderPath)
    if (this.scanProgress !== progress || index === -1) return
    scanner.failedFolders.splice(index, 1)
    this.countGame(scanner, result)
    await this.cleanDuplicateFailedFolders(result.id, scanner)
    if (this.scanProgress !== progress) return

    ipcManager.send('scanner:scan-folder-fixed', { ...progress })
    eventBus.emit(
      'scanner:folder-fixed',
      { scannerId, folderPath, gameId },
      { source: 'game-scanner' }
    )
  }

  private async cleanDuplicateFailedFolders(dbId: string, scanner: ScannerProgress): Promise<void> {
    if (!scanner.failedFolders.length) return
    // Cleanup is best-effort after the game has been saved. Those folders were
    // still processed, so keep both directory totals accurate.
    try {
      const root = await GameDBManager.getGameLocalValue(dbId, 'utils.rootPath')
      if (root)
        scanner.failedFolders = scanner.failedFolders.filter((f) => !isPathWithinRoot(f.path, root))
    } catch (error) {
      log.warn('[Scanner] Could not reconcile failed folders', error)
    }
  }

  private ignoreFailedFolder(scannerId: string, folderPath: string): void {
    try {
      // Find the scanner progress
      const scannerProgress = this.scanProgress.scannerProgresses[scannerId]
      if (!scannerProgress) {
        throw new Error('Scanner not found')
      }

      // Find the failed folder
      const index = scannerProgress.failedFolders.findIndex((f) => f.path === folderPath)
      if (index === -1) {
        throw new Error('Failed folder not found')
      }

      // Remove from failed list
      scannerProgress.failedFolders.splice(index, 1)
      ipcManager.send('scanner:scan-progress', { ...this.scanProgress })
      eventBus.emit(
        'scanner:folder-ignored',
        {
          scannerId,
          folderPath
        },
        { source: 'game-scanner' }
      )
    } catch (error) {
      log.error('[Scanner] Ignore failed folder failed:', error)
      throw error
    }
  }

  public getScanProgress(): OverallScanProgress {
    return { ...this.scanProgress }
  }

  public async startPeriodicScan(): Promise<void> {
    // Stop existing timer scan
    this.stopPeriodicScan()
    try {
      // Get global scanner configuration
      const scannerConfig = await this.getGlobalScannerConfig()
      if (!scannerConfig.list || Object.keys(scannerConfig.list).length === 0) {
        console.log('No scan directories configured, cannot start periodic scan')
        return
      }

      // Get global scan interval
      const interval = scannerConfig.interval

      // Check if valid scan interval is set (interval <= 0 means auto scan is disabled)
      if (!interval || interval <= 0) {
        log.info('[Scanner] Periodic scan is disabled (interval is <= 0)')
        return
      }

      // Ensure interval is at least 5 minutes to prevent frequent scanning
      const safeInterval = Math.min(Math.max(interval, 60000 * 5), 2147483647)
      log.info(`[Scanner] Setting global periodic scan at ${safeInterval}ms`)

      // Record last scan time
      this.lastScanTime = Date.now()

      // Set global timer
      this.globalScanTimer = setInterval(async () => {
        // Skip this scan if already scanning
        if (this.scanProgress.status === 'scanning') {
          console.log(`Periodic scan triggered, but scan in progress, skipping this scan`)
          return
        }
        log.info(`[Scanner] Periodic global scan triggered`)
        try {
          await this.startScan()
        } catch (error) {
          log.error(`[Scanner] Global periodic scan failed:`, error)
        }
      }, safeInterval)
      log.info(`[Scanner] Global periodic scan started`)
    } catch (error) {
      log.error('[Scanner] Start periodic scan failed:', error)
      throw error
    }
  }

  public stopPeriodicScan(): boolean {
    if (this.globalScanTimer) {
      clearInterval(this.globalScanTimer)
      this.globalScanTimer = null
      log.info(`[Scanner] Global periodic scan stopped`)
      return true
    }
    return false
  }

  public async getPeriodicScanStatus(): Promise<{
    active: boolean
    lastScanTime: number
    autoStart: boolean
    interval: number | null
  }> {
    // Get current configured scan interval
    let interval: number | null = null
    try {
      const scannerConfig = await this.getGlobalScannerConfig()
      interval = scannerConfig.interval || null
    } catch (error) {
      console.error('Failed to get scan interval:', error)
    }
    return {
      active: this.globalScanTimer !== null,
      lastScanTime: this.lastScanTime,
      autoStart: this.autoStartPeriodicScan,
      interval
    }
  }
}

export const GameScannerManager = new GameScanner()

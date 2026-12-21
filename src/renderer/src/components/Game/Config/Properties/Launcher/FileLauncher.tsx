import React, { useCallback, useEffect, useImperativeHandle, useState } from 'react'
import type { KirikiriTouchInfo } from '@appTypes/models'
import { useTranslation } from 'react-i18next'
import { ipcManager } from '~/app/ipc'
import { Button } from '~/components/ui/button'
import { Input } from '~/components/ui/input'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue
} from '~/components/ui/select'
import { Separator } from '~/components/ui/separator'
import { Switch } from '~/components/ui/switch'
import { useGameLocalState } from '~/hooks'
import { cn } from '~/utils'
import { GameTouchSettings } from './GameTouchSettings'

export interface FileLauncherHandle {
  save: () => Promise<void>
}

function KirikiriTouchSetting({
  gameId,
  path
}: {
  gameId: string
  path: string
}): React.JSX.Element | null {
  const { t } = useTranslation('game')
  const [mode, setMode] = useGameLocalState(gameId, 'launcher.kirikiriTouch')
  const [engine, setEngine] = useState<KirikiriTouchInfo | null>(null)

  useEffect(() => {
    let current = true
    setEngine(null)
    if (!path) return
    ipcManager
      .invoke('launcher:kirikiri-touch', gameId, path)
      .then((info) => {
        if (current) setEngine(info)
      })
      .catch(() => {
        // Engine detection is optional. Keep normal file settings available.
      })
    return () => {
      current = false
    }
  }, [gameId, path])

  if (!engine) return null
  const label = t('detail.properties.launcher.touch.title')
  return (
    <>
      <div className="whitespace-nowrap select-none">{label}</div>
      <div className="flex items-center gap-3 flex-wrap">
        <Select
          value={mode ?? 'auto'}
          onValueChange={(value) => {
            if (value === 'auto' || value === 'mouse' || value === 'native') void setMode(value)
          }}
        >
          <SelectTrigger aria-label={label} data-kirikiri-touch="" className="min-w-[150px]">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="auto">
              {engine.configured
                ? t('detail.properties.launcher.touch.configured')
                : t('detail.properties.launcher.touch.auto')}
            </SelectItem>
            <SelectItem value="mouse">{t('detail.properties.launcher.touch.mouse')}</SelectItem>
            <SelectItem value="native">{t('detail.properties.launcher.touch.native')}</SelectItem>
          </SelectContent>
        </Select>
        <span className="text-xs text-muted-foreground">Kirikiri Z {engine.version}</span>
      </div>
    </>
  )
}

function FileLauncherComponent(
  { gameId }: { gameId: string },
  ref: React.Ref<FileLauncherHandle>
): React.JSX.Element {
  const { t } = useTranslation('game')
  const [path, setPath, savePath, setPathAndSave] = useGameLocalState(
    gameId,
    'launcher.fileConfig.path',
    true
  )
  const [saved] = useGameLocalState(gameId, 'launcher.fileConfig')
  const [touchClickPath, setTouchClickPath] = useGameLocalState(gameId, 'launcher.touchClickPath')
  const tapHint = React.useId()
  const [savingPath, setSavingPath] = useState(false)
  const [monitorMode, setMonitorMode] = useGameLocalState(gameId, 'launcher.fileConfig.monitorMode')
  const [monitorPath, setMonitorPath, saveMonitorPath, setMonitorPathAndSave] = useGameLocalState(
    gameId,
    'launcher.fileConfig.monitorPath',
    true
  )

  async function commitPath(filePath?: string): Promise<void> {
    if (!filePath && saved.path === path) return
    setSavingPath(true)
    try {
      if (filePath) await setPathAndSave(filePath)
      else await savePath()
    } finally {
      setSavingPath(false)
    }
  }

  async function selectFilePath(): Promise<void> {
    const filePath = await ipcManager.invoke('system:select-path-dialog', ['openFile'])
    if (!filePath) {
      return
    }
    await commitPath(filePath)
  }

  async function selectMonitorPath(): Promise<void> {
    if (monitorMode === 'file') {
      const monitorPath = await ipcManager.invoke('system:select-path-dialog', ['openFile'])
      if (!monitorPath) {
        return
      }
      await setMonitorPathAndSave(monitorPath)
    }
    if (monitorMode === 'folder') {
      const monitorPath = await ipcManager.invoke('system:select-path-dialog', ['openDirectory'])
      if (!monitorPath) {
        return
      }
      await setMonitorPathAndSave(monitorPath)
    }
  }

  const saveAll = useCallback(async () => {
    await Promise.all([savePath(), saveMonitorPath()])
  }, [savePath, saveMonitorPath])
  useImperativeHandle(ref, () => ({ save: saveAll }), [saveAll])

  return (
    <>
      {/* File Path */}
      <div className={cn('whitespace-nowrap select-none')}>
        {t('detail.properties.launcher.file.path')}
      </div>
      <div className={cn('flex flex-row gap-3 items-center')}>
        <Input
          className={cn('flex-1')}
          value={path}
          onChange={(e) => setPath(e.target.value)}
          onBlur={() => void commitPath()}
        />
        <Button variant={'outline'} size={'icon'} onClick={selectFilePath}>
          <span className={cn('icon-[mdi--file-outline] w-5 h-5')}></span>
        </Button>
      </div>

      <div className={cn('col-span-2')}>
        <Separator />
      </div>

      {/* Monitor Mode */}
      <div className={cn('whitespace-nowrap select-none')}>
        {t('detail.properties.launcher.monitor.title')}
      </div>
      <div>
        <Select value={monitorMode} onValueChange={setMonitorMode}>
          <SelectTrigger className={cn('min-w-[120px]')}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              <SelectLabel>{t('detail.properties.launcher.monitor.title')}</SelectLabel>
              <SelectItem value="folder">
                {t('detail.properties.launcher.monitor.mode.folder')}
              </SelectItem>
              <SelectItem value="file">
                {t('detail.properties.launcher.monitor.mode.file')}
              </SelectItem>
              <SelectItem value="process">
                {t('detail.properties.launcher.monitor.mode.process')}
              </SelectItem>
            </SelectGroup>
          </SelectContent>
        </Select>
      </div>

      {/* Monitor Path / Process Name */}
      <div className={cn('whitespace-nowrap select-none')}>
        {['folder', 'file'].includes(monitorMode)
          ? t('detail.properties.launcher.monitor.path')
          : t('detail.properties.launcher.monitor.processName')}
      </div>
      <div className={cn('flex flex-row gap-3 items-center')}>
        <Input
          className={cn('flex-1')}
          value={monitorPath}
          onChange={(e) => setMonitorPath(e.target.value)}
          onBlur={saveMonitorPath}
        />
        {['folder', 'file'].includes(monitorMode) && (
          <Button variant={'outline'} size={'icon'} onClick={selectMonitorPath}>
            <span
              className={cn(
                monitorMode === 'folder'
                  ? 'icon-[mdi--folder-open-outline] w-5 h-5'
                  : 'icon-[mdi--file-outline] w-5 h-5'
              )}
            ></span>
          </Button>
        )}
      </div>
      {!savingPath && path === saved.path && !saved.args?.length && (
        <KirikiriTouchSetting key={path} gameId={gameId} path={path} />
      )}
      {window.electron.process.platform === 'win32' &&
        !savingPath &&
        path === saved.path &&
        /^[a-z]:[\\/].+\.exe$/i.test(path) && (
          <>
            <div className="whitespace-nowrap select-none">
              {t('detail.properties.launcher.touch.extend')}
            </div>
            <div className="flex items-center gap-3">
              <Switch
                data-touch-click=""
                aria-label={t('detail.properties.launcher.touch.extend')}
                aria-describedby={tapHint}
                checked={touchClickPath === path}
                onCheckedChange={(on) => void setTouchClickPath(on ? path : '')}
              />
              <span id={tapHint} className="text-xs text-muted-foreground">
                {t('detail.properties.launcher.touch.extendHint')}
              </span>
            </div>
            <GameTouchSettings key={path} gameId={gameId} path={path} />
          </>
        )}
    </>
  )
}

export const FileLauncher = React.forwardRef(FileLauncherComponent)

import { useEffect } from 'react'
import { useGameBatchEditorStore } from '~/components/GameBatchEditor/store'

export function useLibraryShortcut(key: 'a' | 'f', run: () => void): void {
  useEffect(() => {
    function onKey(event: KeyboardEvent): void {
      if (
        !(event.ctrlKey || event.metaKey) ||
        event.altKey ||
        event.shiftKey ||
        event.key.toLowerCase() !== key ||
        event.isComposing ||
        event.defaultPrevented
      )
        return
      const target = event.target
      if (
        target instanceof HTMLElement &&
        (target.isContentEditable || target.closest('input, textarea, select, [role="textbox"]')) &&
        !(key === 'f' && target.id === 'library-search')
      )
        return
      if (
        document.querySelector(
          'dialog[open], .modal.active, [role="dialog"], [role="alertdialog"], [role="menu"]'
        )
      )
        return
      event.preventDefault()
      run()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [key, run])
}

export function useSelectAllGames(gameIds: string[]): void {
  useLibraryShortcut('a', () => {
    useGameBatchEditorStore.getState().updateSelection({ gameIds, mode: 'add' })
  })
}

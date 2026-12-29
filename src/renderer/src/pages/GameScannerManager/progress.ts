import type { OverallScanProgress } from '@appTypes/utils'

export function scanPercent(progress: OverallScanProgress): number {
  if (!progress.totalScanners) return 0
  if (progress.status === 'completed') return 100
  const current = progress.scannerProgresses[progress.currentScannerId]
  const fraction = current?.totalFolders ? current.processedFolders / current.totalFolders : 0
  const percent = ((progress.processedScanners + fraction) / progress.totalScanners) * 100
  return Math.min(99, Math.round(percent))
}

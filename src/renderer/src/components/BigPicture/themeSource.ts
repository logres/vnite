// Never interpret a URL from synced metadata as a local file or network share.
export function themeSource(value?: string, options?: { localOnly: boolean }): string | undefined {
  if (!value) return
  if (/^https:\/\//i.test(value)) {
    if (options?.localOnly) return
    try {
      const url = new URL(value)
      if (!url.username && !url.password && url.protocol === 'https:') return url.href
    } catch {
      return
    }
    return
  }
  if (
    !/^(?:[a-z]:[\\/]|\/(?![\\/]))/i.test(value) ||
    !/\.(mp3|m4a|ogg|flac|wav|opus|webm)$/i.test(value)
  )
    return
  const path = value.replaceAll('\\', '/')
  const prefix = path.startsWith('/') ? 'file:///' : 'file:///' + path.slice(0, 2) + '/'
  return (
    prefix +
    path
      .slice(path.startsWith('/') ? 1 : 3)
      .split('/')
      .map(encodeURIComponent)
      .join('/')
  )
}

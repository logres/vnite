import path from 'path'
import fs from 'fs'

// A shared launcher directory or an arbitrary instrumental track may belong to another game.
export async function localThemes(dir?: string): Promise<string[]> {
  if (!dir || !path.isAbsolute(dir)) return []
  const entries = await fs.promises.readdir(dir, { withFileTypes: true })
  const files = entries.filter(
    (entry) => entry.isFile() && /^bgm\.(mp3|flac|wav|ogg|opus|m4a)$/i.test(entry.name)
  )
  return files.map((file) => path.join(dir, file.name)).sort()
}

export async function findLocalTheme(dir?: string): Promise<string | undefined> {
  // An inaccessible optional track must never block importing the game.
  const files = await localThemes(dir).catch(() => [])
  return files.length === 1 ? files[0] : undefined
}

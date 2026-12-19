import path from 'path'
import fs from 'fs'

// Only use explicitly named sidecars. Never guess from voice clips or numbered tracks.
export async function findLocalTheme(
  dir?: string,
  executable?: string
): Promise<string | undefined> {
  const root = dir || (executable && path.dirname(executable))
  if (!root || !path.isAbsolute(root)) return
  const entries = await fs.promises.readdir(root, { withFileTypes: true }).catch(() => [])
  for (const stem of [
    'bgm',
    'background_music',
    'instrumental',
    'theme_instrumental',
    'op_instrumental'
  ]) {
    const file = entries.find(
      (entry) =>
        entry.isFile() &&
        path.parse(entry.name).name.toLowerCase() === stem &&
        /\.(mp3|flac|wav|ogg|opus|m4a)$/i.test(entry.name)
    )
    if (file) return path.join(root, file.name)
  }
  return
}

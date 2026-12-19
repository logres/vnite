import sharp from 'sharp'

const kinds = ['cover', 'background', 'logo'] as const
export type ArtworkKind = (typeof kinds)[number]
type Artwork<T> = Partial<Record<ArtworkKind, T>>
type Source = 'vndb' | 'steam' | 'package' | 'provider' | 'grid'
type Candidate = { url: string; source: Source }
type Release = {
  vns: { id: string; title: string; rtype: string }[]
  platforms: string[]
  extlinks: { url: string }[]
  images: {
    url: string
    dims: number[]
    type: string
    sexual: number
    votecount: number
    violence: number
  }[]
}
type SteamAsset = { image?: Record<string, string>; image2x?: Record<string, string> }
type Manifest = Record<string, SteamAsset>

export function uniqueSteamLink(links: { url: string }[]): string | undefined {
  const ids = new Set(
    links
      .map(
        (l) =>
          /^https?:\/\/store\.steampowered\.com\/app\/([1-9]\d{0,9})(?:[/?#]|$)/i.exec(l.url)?.[1]
      )
      .filter(Boolean)
  )
  if (ids.size === 1) return [...ids][0]
  return undefined
}

export function releaseArtwork(
  vn: string,
  data: { results: Release[]; more: boolean }
): {
  steamId?: string
  cover?: string
  title?: string
} {
  // Query only official, non-patch releases. A bundle can point to an entirely different edition.
  if (data.more) return {}
  const releases = data.results.filter(
    (r) =>
      r.vns.length === 1 &&
      r.vns[0].id === vn &&
      r.vns[0].rtype === 'complete' &&
      r.platforms.includes('win')
  )
  const cover = releases
    .flatMap((r) => r.images)
    .filter(
      (i) =>
        i.type === 'pkgfront' &&
        i.votecount > 0 &&
        i.sexual === 0 &&
        i.violence === 0 &&
        i.dims[1] >= 900 &&
        i.dims[0] / i.dims[1] >= 0.5 &&
        i.dims[0] / i.dims[1] < 0.9 &&
        /^https:\/\/t\.vndb\.org\/cv\/\d+\/\d+\.jpg$/.test(i.url)
    )
    .sort((a, b) => b.dims[0] * b.dims[1] - a.dims[0] * a.dims[1])[0]
  return {
    steamId: uniqueSteamLink(releases.flatMap((r) => r.extlinks)),
    title: releases[0]?.vns[0].title,
    cover: cover?.url
  }
}

// The manifest supplies relative paths only. Always fetch the actual files from Valve's CDN.
export function steamArtwork(
  appId: string,
  manifest: Manifest,
  language: string,
  assets: Record<string, string> = {}
): Artwork<string[]> {
  if (!/^[1-9]\d{0,9}$/.test(appId)) return {}
  const files = (key: string, legacy: string[]): string[] => {
    const entry = manifest[key]
    const paths = [
      assets[key + '_2x'],
      ...[entry?.image2x, entry?.image].map(
        (set) => set?.[language] || set?.english || set?.japanese
      )
    ]
    const safe = paths.filter(
      (p): p is string =>
        typeof p === 'string' && /^(?:[a-f0-9]{40}\/)?[\w-]+\.(?:jpg|png|webp)$/i.test(p)
    )
    return [...new Set([...safe, ...legacy])]
      .slice(0, 2)
      .map(
        (name) =>
          'https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/' + appId + '/' + name
      )
  }
  return {
    cover: files('library_capsule', ['library_600x900_2x.jpg', 'library_600x900.jpg']),
    // Store capsules are promotional compositions. A library hero may be a scene from the game.
    background: [
      ...files('main_capsule', ['capsule_616x353_2x.jpg']),
      ...files('library_header', ['library_header_2x.jpg'])
    ].slice(0, 3),
    logo: files('library_logo', ['logo_2x.png', 'logo.png'])
  }
}

export function exactGridId(
  titles: string[],
  games: { id: number; name: string }[]
): number | undefined {
  const normalize = (s: string): string =>
    s.normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ')
  const names = titles.filter(Boolean).map(normalize)
  const matches = new Set(
    games
      .filter((g) => Number.isSafeInteger(g.id) && names.includes(normalize(g.name)))
      .map((g) => g.id)
  )
  return matches.size === 1 ? [...matches][0] : undefined
}

const maxBytes = 16 * 1024 * 1024
const maxPixels = 25_000_000
// Never use VNDB's screenshot gallery for an automatic import.
export async function ratedVndbCover(id: string, fetchImage: FetchImage): Promise<string[]> {
  if (!/^v?\d+$/.test(id)) return []
  const response = await fetchImage('https://api.vndb.org/kana/vn', {
    method: 'POST',
    credentials: 'omit',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      filters: ['id', '=', 'v' + id.replace(/^v/, '')],
      fields: 'image{url,sexual,violence,votecount}',
      results: 1
    })
  })
  const img = (await response.json()).results?.[0]?.image
  return img?.votecount > 0 &&
    img.sexual === 0 &&
    img.violence === 0 &&
    /^https:\/\/t\.vndb\.org\/cv\/\d+\/\d+\.jpg$/.test(img.url)
    ? [img.url]
    : []
}
async function readImage(response: Response): Promise<Buffer> {
  if (!response.ok || !response.body || Number(response.headers.get('content-length')) > maxBytes) {
    await response.body?.cancel()
    throw new Error('Missing or oversized artwork')
  }
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      total += value.byteLength
      if (total > maxBytes) throw new Error('Artwork exceeds byte limit')
      chunks.push(value)
    }
    return Buffer.concat(chunks, total)
  } finally {
    await reader.cancel()
  }
}

async function scoreImage(kind: ArtworkKind, buffer: Buffer, source: Source): Promise<number> {
  const image = sharp(buffer, { limitInputPixels: maxPixels })
  const { width: w, height: h, format, hasAlpha, pages } = await image.metadata()
  if (!['jpeg', 'png', 'webp'].includes(format) || (pages ?? 1) > 1 || !w || !h) return 0
  const ratio = w / h
  if (kind === 'logo') {
    if (!hasAlpha || Math.max(w, h) < 160) return 0
    const alpha = await image
      .resize(96, 96, { fit: 'fill' })
      .extractChannel('alpha')
      .raw()
      .toBuffer()
    if (!alpha.some((a) => a < 32) || !alpha.some((a) => a > 128)) return 0
  } else {
    if (kind === 'background' && (ratio < 1.25 || ratio > 4 || w < 640 || h < 300)) return 0
    if (kind === 'cover' && (w < 180 || h < 220 || ratio > 1.8 || ratio < 0.38)) return 0
    // Decode before accepting even a valid-looking header; corrupt files shouldn't win.
    await image.resize(32, 32).raw().toBuffer()
  }
  const suitable =
    kind === 'cover'
      ? ratio <= 0.9 && h >= 850
      : kind === 'background'
        ? w >= 1200 && h >= 600
        : Math.max(w, h) >= 600
  const quality =
    kind === 'cover'
      ? Math.min(h / 1800, 1)
      : kind === 'background'
        ? Math.min(Math.min(w / 1.78, h) / 1440, 1)
        : Math.min(Math.max(w, h) / 1400, 1)
  const bonus = {
    steam: 3,
    package: 2.85,
    vndb: 2.72,
    provider: 1,
    grid: kind === 'background' ? 1.7 : 0.8
  }
  return (suitable ? 4 : 0) + bonus[source] + quality
}

type FetchImage = (url: string, init: RequestInit) => Promise<Response>
export async function chooseArtwork(
  kind: ArtworkKind,
  candidates: Candidate[],
  fetchImage: FetchImage,
  signal: AbortSignal
): Promise<Buffer | undefined> {
  const seen = new Set<string>()
  let best: Buffer | undefined
  let high = 0
  for (const { url, source } of candidates) {
    if (signal.aborted) break
    if (source === 'steam' && high >= 7) continue
    if (!url || seen.has(url)) continue
    seen.add(url)
    try {
      const response = await fetchImage(url, { signal, credentials: 'omit', redirect: 'error' })
      const buffer = await readImage(response)
      const score = await scoreImage(kind, buffer, source)
      if (score > high) {
        best = buffer
        high = score
      }
      if (source === 'steam' && score >= 7 && (kind !== 'cover' || score >= 8)) break
    } catch {
      // Missing 2x variants, invalid images and timeouts are normal. Try the next source.
    }
  }
  return best
}

export interface ArtworkRequest {
  provider: string
  id: string
  names: string[]
  relatedSites: { url: string }[]
  language: string
  manualBackground: boolean
  originals: Artwork<string[]>
}
type FetchGrid = (
  titles: string[],
  steamId: string | undefined,
  kinds: ArtworkKind[],
  signal: AbortSignal
) => Promise<Artwork<string[]>>

export async function resolveArtwork(
  request: ArtworkRequest,
  fetchImage: FetchImage,
  fetchGrid: FetchGrid
): Promise<Artwork<Buffer>> {
  const { provider, id, originals, manualBackground } = request
  const signal = AbortSignal.timeout(14000)
  let steamId = provider === 'steam' ? id : uniqueSteamLink(request.relatedSites)
  const names = [...new Set(request.names.filter(Boolean))]
  let box: string | undefined
  if (provider === 'vndb' && /^v?\d+$/.test(id)) {
    const vn = 'v' + id.replace(/^v/, '')
    try {
      const response = await fetchImage('https://api.vndb.org/kana/release', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal,
        credentials: 'omit',
        body: JSON.stringify({
          filters: ['and', ['vn', '=', ['id', '=', vn]], ['official', '=', 1], ['patch', '!=', 1]],
          fields:
            'vns.id,vns.title,vns.rtype,platforms,extlinks.url,images.url,images.dims,images.type,images.sexual,images.violence,images.votecount',
          results: 100
        })
      })
      const release = releaseArtwork(vn, await response.json())
      steamId ??= release.steamId
      box = release.cover
      if (release.title) names.unshift(release.title)
    } catch {
      /* Offline: keep the configured provider's images. */
    }
  }
  let steam: Artwork<string[]> = {}
  if (steamId && /^[1-9]\d{0,9}$/.test(steamId)) {
    const input = {
      ids: [{ appid: Number(steamId) }],
      context: { language: request.language, country_code: 'US' },
      data_request: { include_assets: true }
    }
    const init: RequestInit = { signal, credentials: 'omit', redirect: 'error' }
    const [assets, manifest] = await Promise.all([
      fetchImage(
        'https://api.steampowered.com/IStoreBrowseService/GetItems/v1/?input_json=' +
          encodeURIComponent(JSON.stringify(input)),
        init
      )
        .then((r) => r.json())
        .then((data) => {
          const item = data.response?.store_items?.[0]
          return item?.appid === Number(steamId) && item.success === 1 ? item.assets : {}
        })
        .catch(() => ({})),
      fetchImage('https://api.steamcmd.net/v1/info/' + steamId, init)
        .then((r) => r.json())
        .then((data) => data.data?.[steamId!]?.common?.library_assets_full ?? {})
        .catch(() => ({}))
    ])
    steam = steamArtwork(steamId, manifest, request.language, assets)
  }
  const wanted = kinds.filter((k) => k !== 'background' || !manualBackground)
  const result: Artwork<Buffer> = {}
  await Promise.all(
    wanted.map(async (kind) => {
      const candidates: Candidate[] = (steam[kind] ?? []).map((url) => ({ url, source: 'steam' }))
      if (kind === 'cover' && box) candidates.push({ url: box, source: 'package' })
      const original = originals.cover?.[0]
      if (
        kind === 'cover' &&
        candidates.length &&
        provider === 'vndb' &&
        original?.startsWith('https://t.vndb.org/cv/')
      ) {
        candidates.push({ url: original, source: 'vndb' })
      }
      result[kind] = await chooseArtwork(kind, candidates, fetchImage, signal)
    })
  )

  // Community heroes and generic background lists can be gameplay or story CGs.
  // Leave the slot empty when no publisher banner exists. Big Picture then uses the poster.
  const missing = wanted.filter((k) => k !== 'background' && !result[k])
  if (!missing.length || signal.aborted) return result
  // Leave time for the configured provider when the optional grid service stalls.
  const gridSignal = AbortSignal.any([signal, AbortSignal.timeout(3500)])
  const grid: Artwork<string[]> = await fetchGrid(names, steamId, missing, gridSignal).catch(
    () => ({})
  )
  await Promise.all(
    missing.map(async (kind) => {
      const candidates: Candidate[] = []
      for (const url of originals[kind]?.slice(0, 2) ?? []) {
        if (/^https?:\/\//i.test(url)) candidates.push({ url, source: 'provider' })
      }
      for (const url of grid[kind]?.slice(0, 2) ?? []) candidates.push({ url, source: 'grid' })
      result[kind] = await chooseArtwork(kind, candidates, fetchImage, signal)
    })
  )
  return result
}

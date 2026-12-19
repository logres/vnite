import { exactGridId, type ArtworkKind } from '../../services/hdArtwork'
import { isHttpError, logScraperError } from '../../errors'
import { createScraperFetch, readScraperJson } from '../../request'
import {
  getGameBackgroundsByName as getGameBackgroundsByNameFromSteam,
  getGameBackgrounds as getGameBackgroundsFromSteam,
  getGameCoverByName as getGameCoverByNameFromSteam,
  getGameCover as getGameCoverFromSteam,
  getGameLogoByName as getGameLogoByNameFromSteam,
  getGameLogo as getGameLogoFromSteam
} from '../steam/common'

const fetch = createScraperFetch()

const STEAMGRIDDB_API_KEY = import.meta.env.VITE_STEAMGRIDDB_API_KEY || ''

const API_ENDPOINT = 'https://www.steamgriddb.com/api/v2'

async function fetchSteamGridDb(
  endpoint: string,
  queryParams?: Record<string, string>,
  signal?: AbortSignal
): Promise<any> {
  const params = new URLSearchParams(queryParams)
  const url = `${API_ENDPOINT}/${endpoint}${queryParams ? `?${params.toString()}` : ''}`

  const response = await fetch(url, {
    signal,
    headers: {
      Authorization: `Bearer ${STEAMGRIDDB_API_KEY}`
    }
  })

  return await readScraperJson(response)
}

export async function getGameCovers(steamId: string): Promise<string[]> {
  try {
    const idData = (await fetchSteamGridDb(`games/steam/${steamId}`)) as {
      data: { id: number }
    }
    const gameId = idData?.data?.id

    if (!gameId) {
      console.warn(`Can't find the game: ${steamId}`)
      return []
    }

    const data = await fetchSteamGridDb(`grids/game/${gameId}`)

    const urls = data?.data?.map((grid: any) => grid.url) || []

    // Put the steam official cover at the beginning of the array
    const coverUrl = await getGameCoverFromSteam(steamId).catch((error) => {
      logScraperError(error, 'Steam', 'optional cover', 'warn')
      return ''
    })
    if (coverUrl) {
      urls.unshift(coverUrl)
    }
    return urls
  } catch (error) {
    if (isHttpError(error, 404)) return []
    throw error
  }
}

export async function getGameCoversByName(gameName: string): Promise<string[]> {
  try {
    const searchData = (await fetchSteamGridDb(
      `search/autocomplete/${encodeURIComponent(gameName)}`
    )) as { data: { id: number }[] }
    const gameId = searchData?.data?.[0]?.id

    if (!gameId) {
      console.warn(`Can't find the game: ${gameName}`)
      return []
    }

    const data = await fetchSteamGridDb(`grids/game/${gameId}`)

    const urls = data?.data?.map((grid: any) => grid.url) || []

    // Put the steam official cover at the beginning of the array
    const coverUrl = await getGameCoverByNameFromSteam(gameName).catch((error) => {
      logScraperError(error, 'Steam', 'optional cover', 'warn')
      return ''
    })
    if (coverUrl) {
      urls.unshift(coverUrl)
    }
    return urls
  } catch (error) {
    if (isHttpError(error, 404)) return []
    throw error
  }
}

export async function getGameBackgrounds(steamId: string): Promise<string[]> {
  try {
    const idData = (await fetchSteamGridDb(`games/steam/${steamId}`)) as {
      data: { id: number }
    }
    const gameId = idData?.data?.id

    if (!gameId) {
      console.warn(`Can't find the game: ${steamId}`)
      return []
    }

    const data = await fetchSteamGridDb(`heroes/game/${gameId}`)

    const urls = data?.data?.map((hero: any) => hero.url) || []

    // Put the steam official background at the beginning of the array
    const heroUrl = await getGameBackgroundsFromSteam(steamId).catch((error) => {
      logScraperError(error, 'Steam', 'optional background', 'warn')
      return []
    })
    if (heroUrl[0]) {
      urls.unshift(heroUrl[0])
    }
    return urls
  } catch (error) {
    if (isHttpError(error, 404)) return []
    throw error
  }
}

export async function getGameBackgroundsByName(gameName: string): Promise<string[]> {
  try {
    const searchData = (await fetchSteamGridDb(
      `search/autocomplete/${encodeURIComponent(gameName)}`
    )) as { data: { id: number }[] }
    const gameId = searchData?.data?.[0]?.id

    if (!gameId) {
      console.warn(`Can't find the game: ${gameName}`)
      return []
    }

    const data = await fetchSteamGridDb(`heroes/game/${gameId}`)

    const urls = data?.data?.map((hero: any) => hero.url) || []

    // Put the steam official background at the beginning of the array
    const heroUrl = await getGameBackgroundsByNameFromSteam(gameName).catch((error) => {
      logScraperError(error, 'Steam', 'optional background', 'warn')
      return []
    })
    if (heroUrl[0]) {
      urls.unshift(heroUrl[0])
    }
    return urls
  } catch (error) {
    if (isHttpError(error, 404)) return []
    throw error
  }
}

export async function getGameLogos(steamId: string): Promise<string[]> {
  try {
    const idData = (await fetchSteamGridDb(`games/steam/${steamId}`)) as {
      data: { id: number }
    }
    const gameId = idData?.data?.id

    if (!gameId) {
      console.warn(`Can't find the game: ${steamId}`)
      return []
    }

    const data = await fetchSteamGridDb(`logos/game/${gameId}`)

    const urls = data?.data?.map((logo: any) => logo.url) || []

    // Put the steam official logo at the beginning of the array
    const logoUrl = await getGameLogoFromSteam(steamId).catch((error) => {
      logScraperError(error, 'Steam', 'optional logo', 'warn')
      return ''
    })
    if (logoUrl) {
      urls.unshift(logoUrl)
    }
    return urls
  } catch (error) {
    if (isHttpError(error, 404)) return []
    throw error
  }
}

export async function getGameLogosByName(gameName: string): Promise<string[]> {
  try {
    const searchData = (await fetchSteamGridDb(
      `search/autocomplete/${encodeURIComponent(gameName)}`
    )) as { data: { id: number }[] }
    const gameId = searchData?.data?.[0]?.id

    if (!gameId) {
      console.warn(`Can't find the game: ${gameName}`)
      return []
    }

    const data = await fetchSteamGridDb(`logos/game/${gameId}`)

    const urls = data?.data?.map((logo: any) => logo.url) || []

    // Put the steam official logo at the beginning of the array
    const logoUrl = await getGameLogoByNameFromSteam(gameName).catch((error) => {
      logScraperError(error, 'Steam', 'optional logo', 'warn')
      return ''
    })
    if (logoUrl) {
      urls.unshift(logoUrl)
    }
    return urls
  } catch (error) {
    if (isHttpError(error, 404)) return []
    throw error
  }
}

export async function getGameIcons(steamId: string): Promise<string[]> {
  try {
    const idData = (await fetchSteamGridDb(`games/steam/${steamId}`)) as {
      data: { id: number }
    }
    const gameId = idData?.data?.id

    if (!gameId) {
      console.warn(`Can't find the game: ${steamId}`)
      return []
    }

    const data = await fetchSteamGridDb(`icons/game/${gameId}`)

    const urls = data?.data?.map((icon: any) => icon.url) || []

    return urls
  } catch (error) {
    if (isHttpError(error, 404)) return []
    throw error
  }
}

export async function getGameIconsByName(gameName: string): Promise<string[]> {
  try {
    const searchData = (await fetchSteamGridDb(
      `search/autocomplete/${encodeURIComponent(gameName)}`
    )) as { data: { id: number }[] }
    const gameId = searchData?.data?.[0]?.id

    if (!gameId) {
      console.warn(`Can't find the game: ${gameName}`)
      return []
    }

    const data = await fetchSteamGridDb(`icons/game/${gameId}`)

    const urls = data?.data?.map((icon: any) => icon.url) || []

    return urls
  } catch (error) {
    if (isHttpError(error, 404)) return []
    throw error
  }
}

/** Unlike an interactive search, importing must never pick the first fuzzy hit. */
export async function getMatchedGridArtwork(
  names: string[],
  steamId: string | undefined,
  kinds: ArtworkKind[],
  signal: AbortSignal
): Promise<Partial<Record<ArtworkKind, string[]>>> {
  if (!STEAMGRIDDB_API_KEY) return {}
  let id: number | undefined
  if (steamId) {
    if (!/^[1-9]\d{0,9}$/.test(steamId)) return {}
    const match = await fetchSteamGridDb('games/steam/' + steamId, undefined, signal)
    id = match.data?.id
  } else {
    for (const name of [...new Set(names)].slice(0, 2)) {
      const results = await fetchSteamGridDb(
        'search/autocomplete/' + encodeURIComponent(name),
        undefined,
        signal
      )
      id = exactGridId(names, results.data ?? [])
      if (id) break
    }
  }
  if (!id || !Number.isSafeInteger(id)) return {}
  const endpoints = { cover: 'grids', background: 'heroes', logo: 'logos' }
  const result: Partial<Record<ArtworkKind, string[]>> = {}
  await Promise.all(
    kinds.map(async (kind) => {
      try {
        const response = await fetchSteamGridDb(
          endpoints[kind] + '/game/' + id,
          { nsfw: 'false', humor: 'false', types: 'static' },
          signal
        )
        const assets: {
          url: string
          nsfw?: boolean
          humor?: boolean
          width: number
          height: number
        }[] = response.data ?? []
        result[kind] = assets
          .filter(
            (a) =>
              !a.nsfw &&
              !a.humor &&
              /^https:\/\/cdn\d*\.steamgriddb\.com\//.test(a.url) &&
              (kind !== 'cover' || a.height > a.width)
          )
          .sort((a, b) => b.width * b.height - a.width * a.height)
          .slice(0, 2)
          .map((a) => a.url)
      } catch (error) {
        if (!signal.aborted) logScraperError(error, 'SteamGridDB', 'optional artwork', 'warn')
      }
    })
  )
  return result
}

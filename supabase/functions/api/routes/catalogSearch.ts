import { Hono } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import { z } from 'zod'
import { type AppEnv, requireAdmin } from '../lib/auth.ts'
import { supabaseAdmin } from '../lib/supabase.ts'

type CatalogSource =
  | 'anilist'
  | 'mal'
  | 'fandom_es'
  | 'fandom_en'
  | 'giantbomb'
  | 'wikipedia'
  | 'tvmaze'
  | 'theaudiodb'

type CatalogResult = {
  id: string
  name: string
  series: string
  description: string
  imageUrl: string | null
  source: CatalogSource
  slug: string
  sourceUrl: string | null
}

type FandomWikiCandidate = {
  id: string
  host: string
  name: string
  series: string
  sourceUrl: string
  categoryTitle?: string
}

type CharacterQuantity = number | 'all'

type CastImportResult = {
  results: CatalogResult[]
  skippedExisting: number
  skippedQueued: number
}

type CatalogCardIdentity = {
  slug: string
  name: string
  series_name: string
}

const querySchema = z.object({
  q: z.string().trim().min(2).max(100),
  source: z.enum([
    'anilist',
    'mal',
    'fandom_es',
    'fandom_en',
    'giantbomb',
    'wikipedia',
    'tvmaze',
    'theaudiodb',
  ]),
  type: z.enum(['series', 'character']).default('series'),
  wiki: z.string().trim().max(120).optional(),
})

const castImportSchema = z.object({
  source: z.enum([
    'anilist',
    'mal',
    'tvmaze',
    'fandom_es',
    'fandom_en',
    'giantbomb',
    'wikipedia',
    'theaudiodb',
  ]),
  id: z.string().trim().min(1).max(120),
  series: z.string().trim().min(1).max(120),
  category: z.string().trim().max(200).optional(),
  quantity: z.union([z.literal('all'), z.number().int().min(1).max(1000)]).default(20),
  excludeKeys: z.array(z.string().trim().max(210)).max(5000).default([]),
})

const anilistCharacterSchema = z.object({
  id: z.number(),
  name: z.object({ full: z.string() }),
  description: z.string().nullable().optional(),
  image: z.object({ large: z.string().nullable().optional() }).nullable().optional(),
  siteUrl: z.string().nullable().optional(),
})

const anilistSeriesSchema = z.object({
  id: z.number(),
  title: z.object({
    userPreferred: z.string().nullable().optional(),
    romaji: z.string().nullable().optional(),
    english: z.string().nullable().optional(),
  }),
  description: z.string().nullable().optional(),
  coverImage: z
    .object({
      extraLarge: z.string().nullable().optional(),
      large: z.string().nullable().optional(),
    })
    .nullable()
    .optional(),
  siteUrl: z.string().nullable().optional(),
})

const anilistSearchResponseSchema = z.object({
  data: z.object({
    Page: z.object({
      characters: z.array(anilistCharacterSchema).optional(),
      media: z.array(anilistSeriesSchema).optional(),
    }),
  }),
})

const malAnimeSchema = z.object({
  id: z.number(),
  title: z.string(),
  main_picture: z
    .object({
      large: z.string().nullable().optional(),
      medium: z.string().nullable().optional(),
    })
    .nullable()
    .optional(),
  alternative_titles: z
    .object({
      en: z.string().nullable().optional(),
      ja: z.string().nullable().optional(),
      synonyms: z.array(z.string()).optional(),
    })
    .nullable()
    .optional(),
  synopsis: z.string().nullable().optional(),
  mean: z.number().nullable().optional(),
})

const malSearchResponseSchema = z.object({
  data: z.array(z.object({ node: malAnimeSchema })),
})

const jikanCharacterResponseSchema = z.object({
  data: z.array(
    z.object({
      character: z.object({
        mal_id: z.number(),
        name: z.string(),
        url: z.string().nullable().optional(),
        images: z
          .object({
            webp: z.object({ image_url: z.string().nullable().optional() }).optional(),
            jpg: z.object({ image_url: z.string().nullable().optional() }).optional(),
          })
          .optional(),
      }),
    }),
  ),
  pagination: z.object({ has_next_page: z.boolean().optional() }).optional(),
})

const tvMazeShowSchema = z.object({
  id: z.number(),
  name: z.string(),
  summary: z.string().nullable().optional(),
  url: z.string().nullable().optional(),
  image: z
    .object({
      medium: z.string().nullable().optional(),
      original: z.string().nullable().optional(),
    })
    .nullable()
    .optional(),
})

const tvMazeSearchResponseSchema = z.array(z.object({ show: tvMazeShowSchema }))

const tvMazeCastResponseSchema = z.array(
  z.object({
    person: z.object({
      id: z.number(),
      name: z.string(),
      url: z.string().nullable().optional(),
      image: z
        .object({
          medium: z.string().nullable().optional(),
          original: z.string().nullable().optional(),
        })
        .nullable()
        .optional(),
    }),
    character: z
      .object({
        id: z.number().optional(),
        name: z.string(),
        url: z.string().nullable().optional(),
        image: z
          .object({
            medium: z.string().nullable().optional(),
            original: z.string().nullable().optional(),
          })
          .nullable()
          .optional(),
      })
      .nullable(),
  }),
)

const fandomPageSchema = z.object({
  pageid: z.number(),
  title: z.string(),
  extract: z.string().nullable().optional(),
  original: z.object({ source: z.string() }).nullable().optional(),
  thumbnail: z.object({ source: z.string() }).nullable().optional(),
})

const fandomArticleSummarySchema = z.object({
  id: z.number(),
  title: z.string(),
  abstract: z.string().nullable().optional(),
  thumbnail: z.string().nullable().optional(),
  url: z.string().nullable().optional(),
})

const fandomSiteInfoSchema = z.object({
  query: z.object({
    general: z.object({ sitename: z.string().optional() }),
  }),
})

const fandomCategoryMembersSchema = z.object({
  query: z.object({
    categorymembers: z
      .array(
        z.object({
          pageid: z.number(),
          title: z.string(),
        }),
      )
      .default([]),
  }),
  continue: z
    .object({
      cmcontinue: z.string(),
      continue: z.string().optional(),
    })
    .optional(),
})

const giantBombSearchSchema = z.object({
  results: z.array(
    z.object({
      id: z.number(),
      name: z.string(),
      deck: z.string().nullable().optional(),
      image: z
        .object({
          medium_url: z.string().nullable().optional(),
          super_url: z.string().nullable().optional(),
          thumb_url: z.string().nullable().optional(),
          small_url: z.string().nullable().optional(),
        })
        .nullable()
        .optional(),
      first_appeared_in_game: z
        .object({ name: z.string().nullable().optional() })
        .nullable()
        .optional(),
      site_detail_url: z.string().nullable().optional(),
    }),
  ),
  number_of_total_results: z.number().optional(),
})

const giantBombCharacterSchema = z.object({
  id: z.number(),
  name: z.string(),
  deck: z.string().nullable().optional(),
  image: z
    .object({
      medium_url: z.string().nullable().optional(),
      super_url: z.string().nullable().optional(),
      thumb_url: z.string().nullable().optional(),
      small_url: z.string().nullable().optional(),
    })
    .nullable()
    .optional(),
  first_appeared_in_game: z
    .object({ name: z.string().nullable().optional() })
    .nullable()
    .optional(),
  site_detail_url: z.string().nullable().optional(),
})

const wikiSearchSchema = z.object({
  batchcomplete: z.union([z.boolean(), z.string()]).optional(),
  query: z.object({
    pages: z.record(z.string(), z.any()).or(z.array(z.any())).optional(),
  }),
})

const theAudioDBSchema = z.object({
  artists: z.array(
    z.object({
      idArtist: z.string(),
      strArtist: z.string(),
      strGenre: z.string().nullable().optional(),
      strCategory: z.string().nullable().optional(),
      strArtistThumb: z.string().nullable().optional(),
      strArtistBanner: z.string().nullable().optional(),
      strWebsite: z.string().nullable().optional(),
    }),
  ),
})

class CatalogProviderError extends Error {
  constructor(
    message: string,
    readonly statusCode: number,
    readonly retryAfter: string | null = null,
  ) {
    super(message)
    this.name = 'CatalogProviderError'
  }
}

class CatalogDatabaseError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'CatalogDatabaseError'
  }
}

function secureUrl(value: string | null | undefined) {
  if (!value) return null
  try {
    const url = new URL(value)
    return url.protocol === 'https:' ? url.toString() : null
  } catch {
    return null
  }
}

function fandomImageUrl(value: string | null | undefined) {
  const image = secureUrl(value)
  if (!image) return null
  const url = new URL(image)
  if (url.hostname === 'static.wikia.nocookie.net') {
    const revisionPath = '/revision/latest'
    const revisionIndex = url.pathname.indexOf(revisionPath)
    if (revisionIndex >= 0) {
      url.pathname = url.pathname.slice(0, revisionIndex + revisionPath.length)
    }
  }
  return url.toString()
}

function cleanText(value: string | null | undefined) {
  return (value ?? '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (match, num: string) => {
      const codePoint = Number(num)
      return codePoint <= 0x10ffff ? String.fromCodePoint(codePoint) : match
    })
    .replace(/&#x([\da-f]+);/gi, (match, hex: string) => {
      const codePoint = Number.parseInt(hex, 16)
      return codePoint <= 0x10ffff ? String.fromCodePoint(codePoint) : match
    })
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 1000)
}

function slugify(value: string) {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 90)
}

function makeResult(
  result: Omit<CatalogResult, 'slug'> & { slug?: string },
): CatalogResult {
  return { ...result, slug: result.slug || slugify(result.name) }
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function fetchJson(url: string, init?: RequestInit): Promise<unknown> {
  const maxRetries = 3
  let lastError: unknown = null
  for (let attempt = 0; attempt < maxRetries; attempt++) {
    try {
      const response = await fetch(url, {
        ...init,
        signal: AbortSignal.timeout(10_000),
        headers: {
          accept: 'application/json',
          'accept-language': 'es-419,es;q=0.9,en;q=0.6',
          'user-agent': 'WotakoiTCG/1.0 (catalog importer)',
          ...init?.headers,
        },
      })
      if (!response.ok) {
        const retryAfter = response.headers.get('retry-after')
        const body = (await response.text()).replace(/\s+/g, ' ').slice(0, 300)
        if (response.status === 429 && attempt < maxRetries - 1) {
          const waitMs = retryAfter ? Number.parseInt(retryAfter, 10) * 1000 : (attempt + 1) * 2000
          await sleep(Math.min(waitMs, 10_000))
          continue
        }
        throw new CatalogProviderError(
          `${new URL(url).hostname} returned HTTP ${response.status}${body ? `: ${body}` : ''}`,
          response.status,
          retryAfter,
        )
      }
      return response.json()
    } catch (error) {
      lastError = error
      if (error instanceof CatalogProviderError && error.statusCode === 429 && attempt < maxRetries - 1) {
        await sleep((attempt + 1) * 2000)
        continue
      }
      throw error
    }
  }
  throw lastError
}

async function fetchGiantBomb(url: string): Promise<unknown> {
  const apiKey = Deno.env.get('GIANTBOMB_API_KEY')?.trim()
  if (!apiKey) {
    throw new CatalogProviderError(
      'Giant Bomb API is not configured. Set GIANTBOMB_API_KEY in Supabase Edge Function secrets.',
      503,
    )
  }
  const urlWithKey = new URL(url)
  if (!urlWithKey.pathname.endsWith('/')) {
    urlWithKey.pathname += '/'
  }
  urlWithKey.searchParams.set('api_key', apiKey)
  urlWithKey.searchParams.set('format', 'json')

  const response = await fetch(urlWithKey.toString(), {
    signal: AbortSignal.timeout(15_000),
    headers: {
      accept: 'application/json',
      'user-agent': 'WotakoiTCG/1.0 (CatalogImporter)',
    },
  })
  if (!response.ok) {
    const body = (await response.text()).replace(/\s+/g, ' ').slice(0, 200)
    throw new CatalogProviderError(
      `Giant Bomb returned HTTP ${response.status}${body ? `: ${body}` : ''}`,
      response.status,
      response.headers.get('retry-after'),
    )
  }
  const contentType = response.headers.get('content-type') ?? ''
  if (!contentType.includes('application/json')) {
    const body = (await response.text()).replace(/\s+/g, ' ').slice(0, 200)
    throw new CatalogProviderError(
      `Giant Bomb returned non-JSON content (${contentType})${body ? `: ${body}` : ''}`,
      response.status,
    )
  }
  return response.json()
}

/* ------------------------------------------------------------------ */
/* AniList                                                            */
/* ------------------------------------------------------------------ */

async function searchAniList(query: string, type: 'series' | 'character') {
  const selection =
    type === 'series'
      ? `media(search: $search, type: ANIME) {
        id title { userPreferred romaji english }
        description(asHtml: false) coverImage { extraLarge large } siteUrl
      }`
      : `characters(search: $search) {
        id name { full } description(asHtml: false) image { large } siteUrl
      }`
  const response = await fetchJson('https://graphql.anilist.co', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      query: `query ($search: String!) { Page(perPage: 15) { ${selection} } }`,
      variables: { search: query },
    }),
  })
  const parsed = anilistSearchResponseSchema.parse(response).data.Page
  if (type === 'character') {
    return (parsed.characters ?? []).map((item) =>
      makeResult({
        id: String(item.id),
        name: item.name.full,
        series: 'Por confirmar',
        description: cleanText(item.description),
        imageUrl: secureUrl(item.image?.large),
        source: 'anilist',
        sourceUrl: secureUrl(item.siteUrl),
      }),
    )
  }
  return (parsed.media ?? []).map((item) => {
    const name =
      item.title.userPreferred ??
      item.title.english ??
      item.title.romaji ??
      `AniList ${item.id}`
    return makeResult({
      id: String(item.id),
      name,
      series: name,
      description: cleanText(item.description),
      imageUrl: secureUrl(item.coverImage?.extraLarge ?? item.coverImage?.large),
      source: 'anilist',
      sourceUrl: secureUrl(item.siteUrl),
    })
  })
}

/* ------------------------------------------------------------------ */
/* MyAnimeList                                                        */
/* ------------------------------------------------------------------ */

async function searchMal(query: string): Promise<CatalogResult[]> {
  const clientId = Deno.env.get('MAL_CLIENT_ID')?.trim()
  if (!clientId) {
    throw new CatalogProviderError(
      'MyAnimeList API is not configured. Set MAL_CLIENT_ID in Supabase Edge Function secrets.',
      503,
    )
  }

  const url = new URL('https://api.myanimelist.net/v2/anime')
  url.searchParams.set('q', query)
  url.searchParams.set('limit', '15')
  url.searchParams.set('fields', 'id,title,main_picture,alternative_titles,synopsis,mean')
  const data = malSearchResponseSchema.parse(
    await fetchJson(url.toString(), {
      headers: { 'X-MAL-CLIENT-ID': clientId },
    }),
  ).data

  return data.map(({ node }) =>
    makeResult({
      id: String(node.id),
      name: node.title,
      series: node.title,
      description: cleanText(node.synopsis),
      imageUrl: secureUrl(node.main_picture?.large || node.main_picture?.medium),
      source: 'mal',
      sourceUrl: `https://myanimelist.net/anime/${node.id}`,
    }),
  )
}

/* ------------------------------------------------------------------ */
/* Fandom (es / en)                                                   */
/* ------------------------------------------------------------------ */

function normalizeFandomHost(value: string) {
  const host = value.toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '')
  const normalized = host.includes('.') ? host : `${host}.fandom.com`
  if (!/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.fandom\.com$/.test(normalized)) {
    throw new Error(
      'Provide a Fandom wiki subdomain, for example onepiece or onepiece.fandom.com.',
    )
  }
  return normalized
}

function fandomSeriesName(host: string) {
  return host
    .split('.')[0]
    .replace(/-/g, ' ')
    .replace(/\b\w/g, (letter) => letter.toUpperCase())
}

function parseFandomInput(value: string) {
  const trimmed = value.trim()
  const url = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`)
  const host = normalizeFandomHost(url.hostname)
  let categoryTitle: string | undefined
  const wikiPage = url.pathname.match(/\/wiki\/(.+)$/i)?.[1]
  if (wikiPage) {
    try {
      const title = decodeURIComponent(wikiPage).replace(/_/g, ' ')
      if (/^(?:categor[ií]a|category):/i.test(title)) categoryTitle = title
    } catch {
      throw new Error('The Fandom category link is malformed.')
    }
  }
  return { host, categoryTitle }
}

function fandomWikiSlugCandidates(query: string) {
  const words =
    query
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .match(/[a-z0-9]+/g) ?? []
  if (words.length === 0) return []

  const candidates = new Set([words.join(''), words.join('-'), slugify(query)])
  if (words.join(' ') === 'hora de aventura') candidates.add('adventuretime')
  return [...candidates].filter(Boolean).map((slug) => `${slug}.fandom.com`)
}

async function searchFandomArticles(
  host: string,
  query: string,
  lang: 'es' | 'en',
  subdomain: 'es' | 'www' | null = null,
) {
  const langPart = subdomain ? `${subdomain}.` : `${lang}.`
  const url = new URL(`https://${langPart}${host}/api.php`)
  url.searchParams.set('action', 'query')
  url.searchParams.set('list', 'search')
  url.searchParams.set('srsearch', query)
  url.searchParams.set('format', 'json')
  url.searchParams.set('uselang', lang)
  const data = await fetchJson(url.toString())
  const search = data as { query?: { search?: { pageid: number; title: string }[] } }
  return (search.query?.search ?? []).map((p) => p.title) ?? []
}

async function validateFandomWiki(
  host: string,
  categoryTitle?: string,
  requestedSeries?: string,
  lang: 'es' | 'en' = 'es',
  subdomain: 'es' | 'www' | null = null,
): Promise<FandomWikiCandidate> {
  const langPart = subdomain ? `${subdomain}.` : `${lang}.`
  const url = new URL(`https://${langPart}${host}/${lang}/api.php`)
  url.searchParams.set('action', 'query')
  url.searchParams.set('meta', 'siteinfo')
  url.searchParams.set('siprop', 'general')
  url.searchParams.set('format', 'json')
  url.searchParams.set('uselang', lang)
  const siteInfo = fandomSiteInfoSchema.parse(await fetchJson(url.toString())).query.general
  const name = siteInfo.sitename?.trim() || fandomSeriesName(host)
  return {
    id: host,
    host,
    name,
    series: requestedSeries?.trim() || name,
    sourceUrl: `https${subdomain ? '.' : ''}://${langPart}${host}/${lang}/`,
    ...(categoryTitle ? { categoryTitle } : {}),
  }
}

const wikidataSearchSchema = z.object({
  search: z.array(
    z.object({
      id: z.string(),
      label: z.string(),
      description: z.string().nullable().optional(),
    }),
  ),
})

const wikidataEntitiesSchema = z.object({
  entities: z.record(
    z.string(),
    z.object({
      claims: z.record(
        z.string(),
        z.array(
          z.object({
            mainsnak: z.object({
              datavalue: z.object({
                value: z.string(),
              }).nullable().optional(),
            }),
          }),
        ),
      ),
      labels: z.record(
        z.string(),
        z.object({ value: z.string() }),
      ),
    }),
  ),
})

async function fetchWikidataFandomWikis(query: string, lang: 'es' | 'en'): Promise<Array<{ id: string; label: string; fandomId?: string }>> {
  const searchUrl = new URL('https://www.wikidata.org/w/api.php')
  searchUrl.searchParams.set('action', 'wbsearchentities')
  searchUrl.searchParams.set('search', query)
  searchUrl.searchParams.set('language', lang === 'es' ? 'es' : 'en')
  searchUrl.searchParams.set('format', 'json')
  searchUrl.searchParams.set('limit', '5')
  searchUrl.searchParams.set('origin', '*')

  const searchData = wikidataSearchSchema.parse(await fetchJson(searchUrl.toString()))
  const results = searchData.search ?? []

  const candidates: Array<{ id: string; label: string; fandomId?: string }> = []
  for (const item of results.slice(0, 3)) {
    try {
      await sleep(800)
      const entityUrl = new URL(`https://www.wikidata.org/w/api.php`)
      entityUrl.searchParams.set('action', 'wbgetentities')
      entityUrl.searchParams.set('ids', item.id)
      entityUrl.searchParams.set('props', 'claims|labels')
      entityUrl.searchParams.set('languages', lang === 'es' ? 'es' : 'en')
      entityUrl.searchParams.set('format', 'json')
      entityUrl.searchParams.set('origin', '*')

      const entityData = wikidataEntitiesSchema.parse(await fetchJson(entityUrl.toString()))
      const entity = entityData.entities[item.id]
      if (!entity) continue

      let fandomId: string | undefined
      const claims = entity.claims ?? {}
      const p6262 = claims['P6262']
      if (p6262 && Array.isArray(p6262)) {
        for (const claim of p6262) {
          const value = claim.mainsnak?.datavalue?.value
          if (typeof value === 'string' && value) {
            fandomId = value
            break
          }
        }
      }

      candidates.push({
        id: item.id,
        label: item.label,
        ...(fandomId ? { fandomId } : {}),
      })
    } catch {
      // Ignora entidades de Wikidata que no se puedan leer
    }
  }
  return candidates
}

async function fetchFandomCrossWikiSuggestions(query: string): Promise<Array<{ host: string; title: string }>> {
  try {
    const url = new URL('https://community.fandom.com/wiki/Special:Search')
    url.searchParams.set('query', query)
    url.searchParams.set('scope', 'cross-wiki')
    url.searchParams.set('navigationSearch', 'true')

    const response = await fetch(url.toString(), {
      signal: AbortSignal.timeout(10_000),
      headers: {
        accept: 'text/html,application/xhtml+xml',
        'accept-language': 'es-419,es;q=0.9,en;q=0.6',
        'user-agent': 'WotakoiTCG/1.0 (catalog importer)',
      },
    })
    if (!response.ok) return []

    const html = await response.text()
    const hosts = new Set<string>()
    const wikiRegex = /https?:\/\/([a-z0-9-]+\.fandom\.com)/gi
    let match: RegExpExecArray | null
    while ((match = wikiRegex.exec(html)) !== null) {
      hosts.add(match[1])
    }
    return Array.from(hosts).map((host) => ({ host, title: host }))
  } catch {
    return []
  }
}

async function resolveFandomWikis(
  query: string,
  wikiInput?: string,
  lang: 'es' | 'en' = 'es',
): Promise<FandomWikiCandidate[]> {
  if (wikiInput?.trim()) {
    const parsedInput = parseFandomInput(wikiInput)
    return [await validateFandomWiki(parsedInput.host, parsedInput.categoryTitle, query, lang)]
  }

  const subdomain = lang === 'es' ? 'es.' : ''

  // 1. Intento vía Wikidata (propiedad P6262 = Fandom wiki ID)
  const wikidataCandidates = await fetchWikidataFandomWikis(query, lang)
  for (const candidate of wikidataCandidates) {
    const host = candidate.fandomId ? normalizeFandomHost(candidate.fandomId) : null
    if (!host) continue
    try {
      const titles = await searchFandomArticles(host, query, lang)
      if (titles.length > 0) {
        return [await validateFandomWiki(host, undefined, query, lang, subdomain as 'es' | 'www' | null)]
      }
    } catch {
      continue
    }
  }

  // 2. Intento vía buscador cross-wiki de Fandom
  const crossWiki = await fetchFandomCrossWikiSuggestions(query)
  for (const entry of crossWiki) {
    try {
      const titles = await searchFandomArticles(entry.host, query, lang)
      if (titles.length > 0) {
        return [await validateFandomWiki(entry.host, undefined, query, lang, subdomain as 'es' | 'www' | null)]
      }
    } catch {
      continue
    }
  }

  // 3. Fallback a slug candidates originales
  const wikiPrefix = query.match(/^([a-z0-9-]+)\s*:\s*.+$/i)?.[1]
  const hosts = wikiPrefix
    ? [normalizeFandomHost(wikiPrefix)]
    : fandomWikiSlugCandidates(query)

  const found: FandomWikiCandidate[] = []
  for (const host of hosts) {
    try {
      const titles = await searchFandomArticles(host, query, lang)
      if (titles.length > 0) {
        found.push(await validateFandomWiki(host, undefined, query, lang, subdomain as 'es' | 'www' | null))
      }
    } catch {
      continue
    }
  }
  return found
}

function fandomPages(payload: unknown) {
  if (!payload || typeof payload !== 'object') return []
  const query = (payload as { query?: { pages?: Record<string, unknown> } }).query
  const pages = query?.pages
  if (!pages || typeof pages !== 'object') return []
  return Object.values(pages).flatMap((page) => {
    const parsed = fandomPageSchema.safeParse(page)
    return parsed.success ? [parsed.data] : []
  })
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

async function fandomPageDetails(
  host: string,
  titles: string[],
  lang: 'es' | 'en' = 'es',
  subdomain: 'es' | 'www' | null = null,
) {
  if (titles.length === 0) return []
  const langPart = subdomain ? `${subdomain}.` : `${lang}.`
  const url = new URL(`https://${langPart}${host}/${lang}/api.php`)
  url.searchParams.set('action', 'query')
  url.searchParams.set('titles', titles.join('|'))
  url.searchParams.set('prop', 'pageimages|extracts')
  url.searchParams.set('piprop', 'original|thumbnail')
  url.searchParams.set('pithumbsize', '400')
  url.searchParams.set('exintro', '1')
  url.searchParams.set('explaintext', '1')
  url.searchParams.set('format', 'json')
  url.searchParams.set('origin', '*')
  url.searchParams.set('uselang', lang)
  const pages = fandomPages(await fetchJson(url.toString()))
  const missingAbstracts = pages.filter((page) => !page.extract)
  if (missingAbstracts.length === 0) return pages

  const summaries = new Map<number, z.infer<typeof fandomArticleSummarySchema>>()
  try {
    const summaryUrl = new URL(`https://${langPart}${host}/api/v1/Articles/Details`)
    summaryUrl.searchParams.set('ids', missingAbstracts.map((page) => page.pageid).join(','))
    const payload = await fetchJson(summaryUrl.toString())
    const root = asRecord(payload)
    const items = asRecord(root?.items)
    for (const value of Object.values(items ?? {})) {
      const parsed = fandomArticleSummarySchema.safeParse(value)
      if (parsed.success) summaries.set(parsed.data.id, parsed.data)
    }
  } catch (error) {
    console.warn(`Fandom article summaries were unavailable from ${host}.`, error)
  }

  const summariesMissing = missingAbstracts.filter(
    (page) => !summaries.get(page.pageid)?.abstract,
  )
  const parsedDescriptions = new Map<number, string>()
  for (let offset = 0; offset < summariesMissing.length; offset += 5) {
    await Promise.all(
      summariesMissing.slice(offset, offset + 5).map(async (page) => {
        try {
          const parseUrl = new URL(`https://${langPart}${host}/${lang}/api.php`)
          parseUrl.searchParams.set('action', 'parse')
          parseUrl.searchParams.set('page', page.title)
          parseUrl.searchParams.set('prop', 'text')
          parseUrl.searchParams.set('section', '0')
          parseUrl.searchParams.set('format', 'json')
          parseUrl.searchParams.set('uselang', lang)
          const payload = z
            .object({
              parse: z.object({ text: z.object({ '*': z.string() }) }),
            })
            .parse(await fetchJson(parseUrl.toString()))
          const paragraphs =
            payload.parse.text['*'].match(/<p\b[^>]*>[\s\S]*?<\/p>/gi) ?? []
          const description = paragraphs
            .map((paragraph) => cleanText(paragraph))
            .find((paragraph) => paragraph.length > 40)
          if (description) parsedDescriptions.set(page.pageid, description)
        } catch (error) {
          console.warn(
            `Unable to extract a Fandom article introduction from ${host}.`,
            error,
          )
        }
      }),
    )
  }

  return pages.map((page) => {
    const summary = summaries.get(page.pageid)
    return {
      ...page,
      extract: page.extract ?? summary?.abstract ?? parsedDescriptions.get(page.pageid),
      original:
        page.original ?? (summary?.thumbnail ? { source: summary.thumbnail } : undefined),
    }
  })
}

function isFandomCharacterTitle(title: string) {
  return (
    !/^(?:Categor[ií]a|Category|Archivo|File):/i.test(title) &&
    !/\/(?:Galer[ií]a|Gallery)$/i.test(title)
  )
}

async function* fandomCategoryMembers(
  host: string,
  category: string,
  lang: 'es' | 'en' = 'es',
  subdomain: 'es' | 'www' | null = null,
) {
  const langPart = subdomain ? `${subdomain}.` : `${lang}.`
  const url = new URL(`https://${langPart}${host}/${lang}/api.php`)
  url.searchParams.set('action', 'query')
  url.searchParams.set('list', 'categorymembers')
  url.searchParams.set('cmtitle', category)
  url.searchParams.set('cmnamespace', '0')
  url.searchParams.set('cmlimit', '500')
  url.searchParams.set('format', 'json')
  url.searchParams.set('uselang', lang)

  const seenContinuations = new Set<string>()
  for (;;) {
    const response = fandomCategoryMembersSchema.parse(await fetchJson(url.toString()))
    for (const page of response.query.categorymembers) {
      if (isFandomCharacterTitle(page.title)) yield page
    }
    const continuation = response.continue
    if (!continuation?.cmcontinue || seenContinuations.has(continuation.cmcontinue)) break
    seenContinuations.add(continuation.cmcontinue)
    url.searchParams.set('cmcontinue', continuation.cmcontinue)
    if (continuation.continue) url.searchParams.set('continue', continuation.continue)
    else url.searchParams.delete('continue')
  }
}

async function searchFandomCharacters(
  query: string,
  lang: 'es' | 'en',
  wikiInput?: string,
): Promise<CatalogResult[]> {
  const wikis = await resolveFandomWikis(query, wikiInput, lang)
  const results: CatalogResult[] = []
  for (const wiki of wikis) {
    const subdomain = lang === 'es' ? ('es' as const) : null
    const categories = [lang === 'es' ? 'Categoría:Personajes' : 'Category:Characters']
    for (const category of categories) {
      for await (const member of fandomCategoryMembers(
        wiki.host,
        category,
        lang,
        subdomain,
      )) {
        const pageUrl = new URL(
          `/wiki/${encodeURIComponent(member.title.replace(/ /g, '_'))}`,
          `https://${lang === 'es' ? 'es.' : ''}${wiki.host}`,
        )
        const result = makeResult({
          id: String(member.pageid),
          name: member.title,
          series: wiki.series,
          description: '',
          imageUrl: null,
          source: lang === 'es' ? 'fandom_es' : 'fandom_en',
          sourceUrl: pageUrl.toString(),
          slug: slugify(`${wiki.series}-${member.title}`),
        })
        results.push(result)
        if (results.length >= 15) break
      }
      if (results.length >= 15) break
    }
    if (results.length >= 15) break
  }
  return results
}

async function searchFandomSpecificCharacter(
  query: string,
  lang: 'es' | 'en',
  wikiInput?: string,
): Promise<CatalogResult[]> {
  const wikis = await resolveFandomWikis(query, wikiInput, lang)
  const results: CatalogResult[] = []
  for (const wiki of wikis) {
    const subdomain = lang === 'es' ? ('es' as const) : null
    const titles = await searchFandomArticles(wiki.host, query, lang, subdomain)
    if (titles.length === 0) continue
    const details = await fandomPageDetails(
      wiki.host,
      titles.slice(0, 10),
      lang,
      subdomain,
    )
    for (const page of details) {
      results.push({
        ...makeResult({
          id: String(page.pageid),
          name: page.title,
          series: wiki.series,
          description: cleanText(page.extract),
          imageUrl: fandomImageUrl(
            page.original?.source ?? page.thumbnail?.source,
          ),
          source: lang === 'es' ? 'fandom_es' : 'fandom_en',
          sourceUrl: `https${lang === 'es' ? '.es.' : '.'}${wiki.host}/wiki/${encodeURIComponent(page.title.replace(/ /g, '_'))}`,
          slug: slugify(`${wiki.series}-${page.title}`),
        }),
      })
      if (results.length >= 15) break
    }
    if (results.length >= 15) break
  }
  return results
}

/* ------------------------------------------------------------------ */
/* Giant Bomb (Personajes de Videojuegos)                             */
/* ------------------------------------------------------------------ */

async function searchGiantBomb(
  query: string,
  type: 'series' | 'character',
): Promise<CatalogResult[]> {
  if (type === 'series') {
    throw new Error('Giant Bomb only supports character search.')
  }

  const searchUrl = new URL('https://www.giantbomb.com/api/search/')
  searchUrl.searchParams.set('query', query)
  searchUrl.searchParams.set('resources', 'character')
  searchUrl.searchParams.set('limit', '15')
  const data = giantBombSearchSchema.parse(await fetchGiantBomb(searchUrl.toString()))

  const results: CatalogResult[] = []
  for (const item of data.results) {
    const image =
      secureUrl(item.image?.super_url) ??
      secureUrl(item.image?.medium_url) ??
      secureUrl(item.image?.thumb_url)
    results.push(
      makeResult({
        id: String(item.id),
        name: item.name,
        series: item.first_appeared_in_game?.name ?? 'Videojuego',
        description: cleanText(item.deck),
        imageUrl: image,
        source: 'giantbomb',
        sourceUrl: secureUrl(item.site_detail_url),
      }),
    )
  }
  return results
}

async function getGiantBombCharacterById(id: string): Promise<CatalogResult> {
  const url = new URL(`https://www.giantbomb.com/api/character/${id}/`)
  const data = giantBombCharacterSchema.parse(await fetchGiantBomb(url.toString()))
  return makeResult({
    id: String(data.id),
    name: data.name,
    series: data.first_appeared_in_game?.name ?? 'Videojuego',
    description: cleanText(data.deck),
    imageUrl:
      secureUrl(data.image?.super_url) ??
      secureUrl(data.image?.medium_url) ??
      secureUrl(data.image?.thumb_url),
    source: 'giantbomb',
    sourceUrl: secureUrl(data.site_detail_url),
  })
}

/* ------------------------------------------------------------------ */
/* Wikipedia / Wikimedia (Personajes Ficticios y Artistas Musicales)  */
/* ------------------------------------------------------------------ */

async function searchWikipedia(
  query: string,
  lang: 'es' | 'en',
  type: 'series' | 'character',
): Promise<CatalogResult[]> {
  const host = lang === 'es' ? 'es.wikipedia.org' : 'en.wikipedia.org'
  const url = new URL(`https://${host}/w/api.php`)
  url.searchParams.set('action', 'query')
  url.searchParams.set('generator', 'search')
  url.searchParams.set('gsrsearch', query)
  url.searchParams.set('gsrnamespace', '0')
  url.searchParams.set('gsrlimit', '15')
  url.searchParams.set('prop', 'pageimages|extracts')
  url.searchParams.set('pithumbsize', '600')
  url.searchParams.set('pilimit', 'max')
  url.searchParams.set('exintro', '1')
  url.searchParams.set('explaintext', '1')
  url.searchParams.set('exlimit', 'max')
  url.searchParams.set('format', 'json')
  url.searchParams.set('formatversion', '2')
  url.searchParams.set('origin', '*')

  const response = await fetch(url.toString(), {
    signal: AbortSignal.timeout(10_000),
    headers: {
      accept: 'application/json',
      'accept-language': 'es-419,es;q=0.9,en;q=0.6',
      'user-agent': 'WotakoiTCG/1.0 (catalog importer)',
    },
  })
  if (!response.ok) {
    const body = (await response.text()).replace(/\s+/g, ' ').slice(0, 300)
    throw new CatalogProviderError(
      `${host} returned HTTP ${response.status}${body ? `: ${body}` : ''}`,
      response.status,
      response.headers.get('retry-after'),
    )
  }
  const data = wikiSearchSchema.parse(await response.json())
  const pages = data.query?.pages ?? []
  const pagesList = Array.isArray(pages) ? pages : Object.values(pages ?? {})
  const results: CatalogResult[] = []

  for (const page of pagesList) {
    const title = page?.title
    const thumbnail = page?.thumbnail
    const image = secureUrl(thumbnail?.source ?? page?.pageimage ?? null)
    if (!image) continue
    const extract = cleanText(page?.extract)
    results.push(
      makeResult({
        id: String(page?.pageid),
        name: title ?? '',
        series: type === 'character' ? 'Personaje / Artista' : title ?? '',
        description: extract,
        imageUrl: image,
        source: 'wikipedia',
        sourceUrl: `https://${host}/wiki/${encodeURIComponent(title?.replace(/ /g, '_') ?? '')}`,
      }),
    )
  }
  return results
}

/* ------------------------------------------------------------------ */
/* TheAudioDB (Artistas Musicales y Bandas)                           */
/* ------------------------------------------------------------------ */

async function searchTheAudioDB(query: string): Promise<CatalogResult[]> {
  const url = new URL('https://www.theaudiodb.com/api/v1/json/2/search.php')
  url.searchParams.set('s', query)
  const data = theAudioDBSchema.parse(await fetchJson(url.toString()))

  return (data.artists ?? []).map((artist) =>
    makeResult({
      id: artist.idArtist,
      name: artist.strArtist,
      series: artist.strCategory ?? artist.strGenre ?? 'Música',
      description: artist.strGenre ?? '',
      imageUrl: secureUrl(artist.strArtistThumb),
      source: 'theaudiodb',
      sourceUrl: secureUrl(artist.strWebsite),
    }),
  )
}

async function getTheAudioDBArtistById(id: string): Promise<CatalogResult | null> {
  const url = new URL('https://www.theaudiodb.com/api/v1/json/2/artist.php')
  url.searchParams.set('i', id)
  const data = theAudioDBSchema.parse(await fetchJson(url.toString()))
  const artist = (data.artists ?? [])[0]
  if (!artist) return null
  return makeResult({
    id: artist.idArtist,
    name: artist.strArtist,
    series: artist.strCategory ?? artist.strGenre ?? 'Música',
    description: artist.strGenre ?? '',
    imageUrl: secureUrl(artist.strArtistThumb),
    source: 'theaudiodb',
    sourceUrl: secureUrl(artist.strWebsite),
  })
}

/* ------------------------------------------------------------------ */
/* Legacy TVMaze                                                      */
/* ------------------------------------------------------------------ */

async function searchTvMaze(query: string): Promise<CatalogResult[]> {
  const url = new URL('https://api.tvmaze.com/search/shows')
  url.searchParams.set('q', query)
  const data = tvMazeSearchResponseSchema.parse(await fetchJson(url.toString()))
  return data.slice(0, 15).map(({ show }) =>
    makeResult({
      id: String(show.id),
      name: show.name,
      series: show.name,
      description: cleanText(show.summary),
      imageUrl: secureUrl(show.image?.original ?? show.image?.medium),
      source: 'tvmaze',
      sourceUrl: secureUrl(show.url),
    }),
  )
}

/* ------------------------------------------------------------------ */
/* Dispatchers                                                        */
/* ------------------------------------------------------------------ */

async function searchCatalog(
  query: string,
  source: CatalogSource,
  type: 'series' | 'character',
  wiki?: string,
): Promise<CatalogResult[]> {
  if (source === 'anilist') return searchAniList(query, type)
  if (source === 'mal') {
    if (type === 'character') {
      throw new Error('MyAnimeList searches series; use AniList to search characters.')
    }
    return searchMal(query)
  }
  if (source === 'fandom_es') return searchFandomCharacters(query, 'es', wiki)
  if (source === 'fandom_en') return searchFandomCharacters(query, 'en', wiki)
  if (source === 'giantbomb') return searchGiantBomb(query, type)
  if (source === 'wikipedia') return searchWikipedia(query, 'en', type)
  if (source === 'theaudiodb') return searchTheAudioDB(query)
  if (type === 'character') {
    throw new Error('TVMaze searches series; use “Importar elenco” to add its characters.')
  }
  return searchTvMaze(query)
}

async function searchFandomSpecificCharacterDirect(
  query: string,
  source: 'fandom_es' | 'fandom_en',
  wiki?: string,
): Promise<CatalogResult[]> {
  const lang = source === 'fandom_es' ? 'es' : 'en'
  return searchFandomSpecificCharacter(query, lang, wiki)
}

function castIdentityKey(series: string, name: string) {
  return slugify(`${series}-${name}`)
}

async function loadExistingCardIdentities(): Promise<CatalogCardIdentity[]> {
  const cards: CatalogCardIdentity[] = []
  const pageSize = 1000
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await supabaseAdmin
      .from('cards')
      .select('slug,name,series_name')
      .order('slug', { ascending: true })
      .range(offset, offset + pageSize - 1)
    if (error) {
      console.error('Unable to load existing cards before catalog cast import.', error)
      throw new CatalogDatabaseError(
        'No se pudo consultar el catálogo para evitar importar cartas duplicadas.',
      )
    }
    const rows = (data ?? []) as CatalogCardIdentity[]
    cards.push(...rows)
    if (rows.length < pageSize) return cards
  }
}

function createCastFilter(
  cards: CatalogCardIdentity[],
  excludeKeys: string[],
  quantity: CharacterQuantity,
) {
  const existingSlugs = new Set(cards.map((card) => card.slug.toLowerCase()))
  const existingIdentities = new Set(
    cards.map((card) => castIdentityKey(card.series_name, card.name)),
  )
  const excluded = new Set(excludeKeys.map((key) => key.toLowerCase()))
  const seen = new Set<string>()
  let skippedExisting = 0
  let skippedQueued = 0

  return {
    accept(result: CatalogResult) {
      const identity = castIdentityKey(result.series, result.name)
      const slug = result.slug.toLowerCase()
      if (seen.has(identity)) return false
      seen.add(identity)
      if (existingSlugs.has(slug) || existingIdentities.has(identity)) {
        skippedExisting += 1
        return false
      }
      if (excluded.has(identity) || excluded.has(slug)) {
        skippedQueued += 1
        return false
      }
      return true
    },
    isFull(results: CatalogResult[]) {
      return quantity !== 'all' && results.length >= quantity
    },
    result(results: CatalogResult[]): CastImportResult {
      return { results, skippedExisting, skippedQueued }
    },
  }
}

async function importFandomCharacters(
  hostInput: string,
  series: string,
  requestedCategory: string | undefined,
  quantity: CharacterQuantity,
  filter: ReturnType<typeof createCastFilter>,
  source: 'fandom_es' | 'fandom_en',
) {
  const host = parseFandomInput(hostInput).host
  const lang = source === 'fandom_es' ? 'es' : 'en'
  const categories = requestedCategory
    ? [requestedCategory]
    : [
        lang === 'es' ? 'Categoría:Personajes' : 'Category:Characters',
        lang === 'es' ? 'Categoría:Personajes_principales' : 'Category:Main_characters',
        lang === 'es' ? 'Categoría:Personajes_secundarios' : 'Category:Supporting_characters',
      ]
  const selected: Array<{ pageid: number; title: string; result: CatalogResult }> = []
  const subdomain = lang === 'es' ? ('es' as const) : null
  for (const category of new Set(categories)) {
    for await (const member of fandomCategoryMembers(host, category, lang, subdomain)) {
      const pageUrl = new URL(
        `/wiki/${encodeURIComponent(member.title.replace(/ /g, '_'))}`,
        `https://${lang === 'es' ? 'es.' : ''}${host}`,
      )
      const result = makeResult({
        id: String(member.pageid),
        name: member.title,
        series,
        description: '',
        imageUrl: null,
        source,
        sourceUrl: pageUrl.toString(),
        slug: slugify(`${series}-${member.title}`),
      })
      if (!filter.accept(result)) continue
      selected.push({ ...member, result })
      if (filter.isFull(selected.map((item) => item.result))) break
    }
    if (filter.isFull(selected.map((item) => item.result))) break
  }

  const results: CatalogResult[] = []
  for (let offset = 0; offset < selected.length; offset += 50) {
    const pageBatch = selected.slice(offset, offset + 50)
    const details = await fandomPageDetails(
      host,
      pageBatch.map((page) => page.title),
      lang,
      subdomain,
    )
    const byId = new Map(details.map((page) => [page.pageid, page]))
    for (const member of pageBatch) {
      const detail = byId.get(member.pageid)
      results.push({
        ...member.result,
        name: detail?.title ?? member.result.name,
        slug: slugify(`${series}-${detail?.title ?? member.result.name}`),
        description: cleanText(detail?.extract),
        imageUrl: fandomImageUrl(detail?.original?.source ?? detail?.thumbnail?.source),
      })
    }
  }
  return filter.result(results)
}

async function collectAniListCharacters(
  animeId: number,
  series: string,
  source: 'anilist' | 'mal',
  _quantity: CharacterQuantity,
  filter: ReturnType<typeof createCastFilter>,
) {
  const results: CatalogResult[] = []
  for (let page = 1; ; page += 1) {
    const payload = await fetchJson('https://graphql.anilist.co', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        query: `query ($id: Int!, $page: Int!) {
          Media(id: $id, type: ANIME) {
            characters(page: $page, perPage: 50, sort: [FAVOURITES_DESC]) {
              pageInfo { hasNextPage }
              edges { role node { id name { full } description(asHtml: false) image { large } siteUrl } }
            }
          }
        }`,
        variables: { id: animeId, page },
      }),
    })
    const media = z
      .object({
        data: z.object({
          Media: z
            .object({
              characters: z.object({
                pageInfo: z.object({ hasNextPage: z.boolean() }),
                edges: z.array(
                  z.object({
                    role: z.string(),
                    node: anilistCharacterSchema,
                  }),
                ),
              }),
            })
            .nullable(),
        }),
      })
      .parse(payload).data.Media
    if (!media) break
    for (const { node } of media.characters.edges) {
      const result = makeResult({
        id: String(node.id),
        name: node.name.full,
        series,
        description: cleanText(node.description),
        imageUrl: secureUrl(node.image?.large),
        source,
        sourceUrl: secureUrl(node.siteUrl),
        slug: slugify(`${series}-${node.name.full}`),
      })
      if (filter.accept(result)) results.push(result)
      if (filter.isFull(results)) return filter.result(results)
    }
    if (!media.characters.pageInfo.hasNextPage || media.characters.edges.length === 0) break
  }
  return filter.result(results)
}

async function findAniListAnimeIdByMal(malId: number) {
  const payload = await fetchJson('https://graphql.anilist.co', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      query: 'query ($malId: Int!) { Media(idMal: $malId, type: ANIME) { id } }',
      variables: { malId },
    }),
  })
  return (
    z
      .object({
        data: z.object({ Media: z.object({ id: z.number() }).nullable() }),
      })
      .parse(payload).data.Media?.id ?? null
  )
}

async function importJikanFallbackCharacters(
  malId: number,
  series: string,
  _quantity: CharacterQuantity,
  filter: ReturnType<typeof createCastFilter>,
) {
  const results: CatalogResult[] = []
  for (let page = 1; ; page += 1) {
    const url = new URL(`https://api.jikan.moe/v4/anime/${malId}/characters`)
    url.searchParams.set('page', String(page))
    const response = jikanCharacterResponseSchema.parse(await fetchJson(url.toString()))
    for (const { character } of response.data) {
      const result = makeResult({
        id: String(character.mal_id),
        name: character.name,
        series,
        description: '',
        imageUrl: secureUrl(
          character.images?.webp?.image_url ?? character.images?.jpg?.image_url,
        ),
        source: 'mal',
        sourceUrl: secureUrl(character.url),
        slug: slugify(`${series}-${character.name}`),
      })
      if (filter.accept(result)) results.push(result)
      if (filter.isFull(results)) return filter.result(results)
    }
    if (!response.pagination?.has_next_page || response.data.length === 0) break
  }
  return filter.result(results)
}

async function importCast(
  source: CatalogSource,
  id: string,
  series: string,
  category: string | undefined,
  quantity: CharacterQuantity,
  excludeKeys: string[],
): Promise<CastImportResult> {
  const cards = await loadExistingCardIdentities()
  const filter = createCastFilter(cards, excludeKeys, quantity)

  if (source === 'fandom_es' || source === 'fandom_en') {
    return importFandomCharacters(
      id,
      series,
      category,
      quantity,
      filter,
      source,
    )
  }

  if (source === 'tvmaze') {
    const data = tvMazeCastResponseSchema.parse(
      await fetchJson(`https://api.tvmaze.com/shows/${encodeURIComponent(id)}/cast`),
    )
    const results: CatalogResult[] = []
    for (const { person, character } of data) {
      const name = character?.name || person.name
      const result = makeResult({
        id: String(character?.id ?? person.id),
        name,
        series,
        description: '',
        imageUrl: secureUrl(
          character?.image?.original ??
            character?.image?.medium ??
            person.image?.original ??
            person.image?.medium,
        ),
        source: 'tvmaze',
        sourceUrl: secureUrl(character?.url ?? person.url),
        slug: slugify(`${series}-${name}`),
      })
      if (filter.accept(result)) results.push(result)
      if (filter.isFull(results)) break
    }
    return filter.result(results)
  }

  if (source === 'giantbomb') {
    try {
      const character = await getGiantBombCharacterById(id)
      if (filter.accept(character)) {
        return filter.result([character])
      }
    } catch {
      // character not found; fall through
    }
    return filter.result([])
  }

  if (source === 'wikipedia') {
    const results = await searchWikipedia(id, 'en', 'character')
    const accepted: CatalogResult[] = []
    for (const result of results) {
      if (filter.accept(result)) accepted.push(result)
      if (filter.isFull(accepted)) break
    }
    return filter.result(accepted)
  }

  if (source === 'theaudiodb') {
    const artist = await getTheAudioDBArtistById(id)
    if (artist && filter.accept(artist)) {
      return filter.result([artist])
    }
    return filter.result([])
  }

  if (source === 'mal') {
    const animeId = await findAniListAnimeIdByMal(Number(id))
    if (animeId !== null) {
      return collectAniListCharacters(animeId, series, 'mal', quantity, filter)
    }
    return importJikanFallbackCharacters(Number(id), series, quantity, filter)
  }

  return collectAniListCharacters(Number(id), series, 'anilist', quantity, filter)
}

export const catalogSearchRouter = new Hono<AppEnv>()
catalogSearchRouter.use('*', requireAdmin)

catalogSearchRouter.get('/catalog/search', async (c) => {
  const parsed = querySchema.safeParse({
    q: c.req.query('q'),
    source: c.req.query('source'),
    type: c.req.query('type') ?? undefined,
    wiki: c.req.query('wiki') ?? undefined,
  })
  if (!parsed.success) {
    return c.json({ error: 'A search term and valid source are required.' }, 400)
  }

  try {
    const { q, source, type, wiki } = parsed.data
    if (source === 'fandom_es' || source === 'fandom_en') {
      if (type === 'character') {
        const results = await searchFandomSpecificCharacterDirect(q, source, wiki)
        return c.json({ results, wikis: [] })
      }
      const wikis = await resolveFandomWikis(q, wiki, source === 'fandom_es' ? 'es' : 'en')
      return c.json({ results: [], wikis })
    }
    if (source === 'mal' && type === 'character') {
      return c.json(
        {
          error: 'MyAnimeList searches series; use AniList to search characters.',
        },
        400,
      )
    }
    if ((source === 'tvmaze' || source === 'mal') && type === 'character') {
      const provider = source === 'mal' ? 'MyAnimeList' : 'TVMaze'
      return c.json(
        {
          error: `${provider} searches series; use AniList to search characters.`,
        },
        400,
      )
    }
    const results = await searchCatalog(q, source, type, wiki)
    return c.json({ results })
  } catch (error) {
    console.error(`Catalog search failed for source ${parsed.data.source}.`, error)
    const status = (error instanceof CatalogProviderError ? error.statusCode : 502) as ContentfulStatusCode
    return c.json(
      {
        error: error instanceof Error ? error.message : 'The selected catalog source failed.',
        details: {
          source: parsed.data.source,
          retryAfter: error instanceof CatalogProviderError ? error.retryAfter : null,
        },
      },
      status,
    )
  }
})

catalogSearchRouter.post('/catalog/cast', async (c) => {
  const rawBody = await c.req.json().catch(() => null)
  const parsed = castImportSchema.safeParse(rawBody)
  if (!parsed.success) {
    return c.json(
      { error: 'A valid source, series ID, and series name are required.' },
      400,
    )
  }

  try {
    const { source, id, series, category, quantity, excludeKeys } = parsed.data
    const result = await importCast(source, id, series, category, quantity, excludeKeys)
    return c.json(result)
  } catch (error) {
    console.error(`Catalog cast import failed for source ${parsed.data.source}.`, error)
    const status = (
      error instanceof CatalogProviderError
        ? error.statusCode
        : error instanceof CatalogDatabaseError
          ? 500
          : 502
    ) as ContentfulStatusCode
    return c.json(
      {
        error: error instanceof Error ? error.message : 'The selected catalog source failed.',
        details: {
          source: parsed.data.source,
          retryAfter: error instanceof CatalogProviderError ? error.retryAfter : null,
        },
      },
      status,
    )
  }
})

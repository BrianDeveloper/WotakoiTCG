import { Router } from 'express'
import { z } from 'zod'
import { requireAdmin } from '../middleware/requireAdmin.js'
import { supabaseAdmin } from '../lib/supabaseAdmin.js'

type CatalogSource = 'anilist' | 'mal' | 'fandom' | 'tvmaze'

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
  source: z.enum(['anilist', 'mal', 'fandom', 'tvmaze']),
  type: z.enum(['series', 'character']).default('series'),
  wiki: z.string().trim().max(120).optional(),
})

const castImportSchema = z.object({
  source: z.enum(['anilist', 'mal', 'tvmaze', 'fandom']),
  id: z.string().trim().min(1).max(120),
  series: z.string().trim().min(1).max(120),
  category: z.string().trim().max(200).optional(),
  quantity: z.union([
    z.literal('all'),
    z.number().int().min(1).max(1000),
  ]).default(20),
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
  coverImage: z.object({
    extraLarge: z.string().nullable().optional(),
    large: z.string().nullable().optional(),
  }).nullable().optional(),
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
  main_picture: z.object({
    large: z.string().nullable().optional(),
    medium: z.string().nullable().optional(),
  }).nullable().optional(),
  alternative_titles: z.object({
    en: z.string().nullable().optional(),
    ja: z.string().nullable().optional(),
    synonyms: z.array(z.string()).optional(),
  }).nullable().optional(),
  synopsis: z.string().nullable().optional(),
  mean: z.number().nullable().optional(),
})

const malSearchResponseSchema = z.object({
  data: z.array(z.object({ node: malAnimeSchema })),
})

const jikanCharacterResponseSchema = z.object({
  data: z.array(z.object({
    character: z.object({
      mal_id: z.number(),
      name: z.string(),
      url: z.string().nullable().optional(),
      images: z.object({
        webp: z.object({ image_url: z.string().nullable().optional() }).optional(),
        jpg: z.object({ image_url: z.string().nullable().optional() }).optional(),
      }).optional(),
    }),
  })),
  pagination: z.object({ has_next_page: z.boolean().optional() }).optional(),
})

const tvMazeShowSchema = z.object({
  id: z.number(),
  name: z.string(),
  summary: z.string().nullable().optional(),
  url: z.string().nullable().optional(),
  image: z.object({
    medium: z.string().nullable().optional(),
    original: z.string().nullable().optional(),
  }).nullable().optional(),
})

const tvMazeSearchResponseSchema = z.array(z.object({ show: tvMazeShowSchema }))

const tvMazeCastResponseSchema = z.array(z.object({
  person: z.object({
    id: z.number(),
    name: z.string(),
    url: z.string().nullable().optional(),
    image: z.object({
      medium: z.string().nullable().optional(),
      original: z.string().nullable().optional(),
    }).nullable().optional(),
  }),
  character: z.object({
    id: z.number().optional(),
    name: z.string(),
    url: z.string().nullable().optional(),
    image: z.object({
      medium: z.string().nullable().optional(),
      original: z.string().nullable().optional(),
    }).nullable().optional(),
  }).nullable(),
}))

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
    categorymembers: z.array(z.object({
      pageid: z.number(),
      title: z.string(),
    })).default([]),
  }),
  continue: z.object({
    cmcontinue: z.string(),
    continue: z.string().optional(),
  }).optional(),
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
    .replace(/&#(\d+);/g, (match, value: string) => {
      const codePoint = Number(value)
      return codePoint <= 0x10ffff ? String.fromCodePoint(codePoint) : match
    })
    .replace(/&#x([\da-f]+);/gi, (match, value: string) => {
      const codePoint = Number.parseInt(value, 16)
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

async function fetchJson(url: string, init?: RequestInit): Promise<unknown> {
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
    const body = (await response.text()).replace(/\s+/g, ' ').slice(0, 300)
    throw new CatalogProviderError(
      `${new URL(url).hostname} returned HTTP ${response.status}${body ? `: ${body}` : ''}`,
      response.status,
      response.headers.get('retry-after'),
    )
  }
  return response.json()
}

async function searchAniList(query: string, type: 'series' | 'character') {
  const selection = type === 'series'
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
    return (parsed.characters ?? []).map((item) => makeResult({
      id: String(item.id),
      name: item.name.full,
      series: 'Por confirmar',
      description: cleanText(item.description),
      imageUrl: secureUrl(item.image?.large),
      source: 'anilist',
      sourceUrl: secureUrl(item.siteUrl),
    }))
  }
  return (parsed.media ?? []).map((item) => {
    const name = item.title.userPreferred ?? item.title.english ?? item.title.romaji ?? `AniList ${item.id}`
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

async function searchMal(query: string): Promise<CatalogResult[]> {
  const clientId = process.env.MAL_CLIENT_ID?.trim()
  if (!clientId) {
    throw new CatalogProviderError(
      'MyAnimeList API is not configured. Set MAL_CLIENT_ID in the project .env file and restart the server.',
      503,
    )
  }

  const url = new URL('https://api.myanimelist.net/v2/anime')
  url.searchParams.set('q', query)
  url.searchParams.set('limit', '15')
  url.searchParams.set('fields', 'id,title,main_picture,alternative_titles,synopsis,mean')
  const data = malSearchResponseSchema.parse(await fetchJson(url.toString(), {
    headers: { 'X-MAL-CLIENT-ID': clientId },
  })).data

  return data.map(({ node }) => makeResult({
    id: String(node.id),
    name: node.title,
    series: node.title,
    description: cleanText(node.synopsis),
    imageUrl: secureUrl(node.main_picture?.large || node.main_picture?.medium),
    source: 'mal',
    sourceUrl: `https://myanimelist.net/anime/${node.id}`,
  }))
}

function normalizeFandomHost(value: string) {
  const host = value.toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '')
  const normalized = host.includes('.') ? host : `${host}.fandom.com`
  if (!/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.fandom\.com$/.test(normalized)) {
    throw new Error('Provide a Fandom wiki subdomain, for example onepiece or onepiece.fandom.com.')
  }
  return normalized
}

function fandomSeriesName(host: string) {
  return host.split('.')[0].replace(/-/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase())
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
  const words = query
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .match(/[a-z0-9]+/g) ?? []
  if (words.length === 0) return []

  const candidates = new Set([words.join(''), words.join('-'), slugify(query)])
  if (words.join(' ') === 'hora de aventura') candidates.add('adventuretime')
  return [...candidates].filter(Boolean).map((slug) => `${slug}.fandom.com`)
}

/** Intenta descubrir wikis reales de Fandom usando la API de sugerencias comunitarias. */
async function fetchFandomSuggestions(query: string): Promise<{host: string; title: string}[]> {
  const url = new URL('https://community.fandom.com/wikia.php')
  url.searchParams.set('controller', 'UnifiedSearchSuggestionsController')
  url.searchParams.set('method', 'getSuggestions')
  url.searchParams.set('query', query)
  url.searchParams.set('format', 'json')
  try {
    const data = await fetchJson(url.toString())
    let items: any[] = []
    if (Array.isArray(data)) {
      items = data
    } else if (data && typeof data === 'object' && 'suggestions' in data) {
      items = (data as any).suggestions
    }
    return items
      .filter((item: any) => item?.title)
      .map((item: any) => {
        const host = item.title?.replace(/ /g, '_').toLowerCase()
        return { host: `${host}.fandom.com`, title: item.title }
      })
  } catch (e) {
    console.warn('Error fetching Fandom suggestions', e)
    return []
  }
}

async function searchFandomArticles(query: string, host: string, lang: 'es' | 'en') {
  const url = new URL(`https://${host}/api.php`)
  url.searchParams.set('action', 'query')
  url.searchParams.set('list', 'search')
  url.searchParams.set('srsearch', query)
  url.searchParams.set('format', 'json')
  url.searchParams.set('uselang', lang)
  const data = await fetchJson(url.toString())
  const search = data as { query: { search: { pageid: number; title: string }[] } }
  return (search.query?.search ?? []).map((p) => p.title) ?? []
}

async function validateFandomWiki(
  host: string,
  categoryTitle?: string,
  requestedSeries?: string,
  lang: 'es' | 'en' = 'es',
): Promise<FandomWikiCandidate> {
  const url = new URL(`https://${host}/${lang}/api.php`)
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
    sourceUrl: `https://${host}/${lang}/`,
    ...(categoryTitle ? { categoryTitle } : {}),
  }
}

async function resolveFandomWikis(query: string, wikiInput?: string): Promise<FandomWikiCandidate[]> {
  // ------------ 1. Intento con la API de sugerencias de Fandom ------------
  const suggestions = await fetchFandomSuggestions(query)
  if (suggestions.length > 0) {
    // Usamos la primera sugerencia que tenga artículos asociados
    const first = suggestions[0]
    const articlesEs = await searchFandomArticles(first.host, query, 'es')
    if (articlesEs.length > 0) {
      return [await validateFandomWiki(first.host, undefined, query, 'es')]
    }
    // Fallback a inglés si el español no tiene artículos
    const articlesEn = await searchFandomArticles(first.host, query, 'en')
    if (articlesEn.length > 0) {
      return [await validateFandomWiki(first.host, undefined, query, 'en')]
    }
  }

  // ------------ 2. Fallback a la lógica original --------------------
  if (wikiInput?.trim()) {
    const parsedInput = parseFandomInput(wikiInput)
    return [await validateFandomWiki(parsedInput.host, parsedInput.categoryTitle, query)]
  }

  const wikiPrefix = query.match(/^([a-z0-9-]+)\s*:\s*.+$/i)?.[1]
  const hosts = wikiPrefix
    ? [normalizeFandomHost(wikiPrefix)]
    : fandomWikiSlugCandidates(query)

  const candidates = await Promise.all(hosts.map(async (host) => {
    // First try Spanish
    const spanishTitles = await searchFandomArticles(query, host, 'es')
    if (spanishTitles.length > 0) {
      return await validateFandomWiki(host, undefined, query, 'es')
    }
    // Fallback to English
    const englishTitles = await searchFandomArticles(query, host, 'en')
    if (englishTitles.length > 0) {
      return await validateFandomWiki(host, undefined, query, 'en')
    }
    return null
  }))
  const matches = candidates.filter((candidate): candidate is FandomWikiCandidate => candidate !== null)
  return matches
}

function fandomPages(payload: unknown) {
  if (!payload || typeof payload !== 'object') return []
  const query = (payload as { query?: { pages?: Record<string, unknown> } }).query
  const pages = query?.pages
  if (!pages || typeof pages !== 'object') return []
  return Object.values(pages)
    .flatMap((page) => {
      const parsed = fandomPageSchema.safeParse(page)
      return parsed.success ? [parsed.data] : []
    })
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null
}

async function fandomPageDetails(host: string, titles: string[]) {
  if (titles.length === 0) return []
  const url = new URL(`https://${host}/es/api.php`)
  url.searchParams.set('action', 'query')
  url.searchParams.set('titles', titles.join('|'))
  url.searchParams.set('prop', 'pageimages|extracts')
  url.searchParams.set('piprop', 'original|thumbnail')
  url.searchParams.set('pithumbsize', '400')
  url.searchParams.set('exintro', '1')
  url.searchParams.set('explaintext', '1')
  url.searchParams.set('format', 'json')
  url.searchParams.set('origin', '*')
  url.searchParams.set('uselang', 'es')
  const pages = fandomPages(await fetchJson(url.toString()))
  const missingAbstracts = pages.filter((page) => !page.extract)
  if (missingAbstracts.length === 0) return pages

  const summaries = new Map<number, z.infer<typeof fandomArticleSummarySchema>>()
  try {
    const summaryUrl = new URL(`https://${host}/api/v1/Articles/Details`)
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

  const summariesMissing = missingAbstracts.filter((page) => !summaries.get(page.pageid)?.abstract)
  const parsedDescriptions = new Map<number, string>()
  for (let offset = 0; offset < summariesMissing.length; offset += 5) {
    await Promise.all(summariesMissing.slice(offset, offset + 5).map(async (page) => {
      try {
        const parseUrl = new URL(`https://${host}/es/api.php`)
        parseUrl.searchParams.set('action', 'parse')
        parseUrl.searchParams.set('page', page.title)
        parseUrl.searchParams.set('prop', 'text')
        parseUrl.searchParams.set('section', '0')
        parseUrl.searchParams.set('format', 'json')
        parseUrl.searchParams.set('uselang', 'es')
        const payload = z.object({
          parse: z.object({ text: z.object({ '*': z.string() }) }),
        }).parse(await fetchJson(parseUrl.toString()))
        const paragraphs = payload.parse.text['*'].match(/<p\b[^>]*>[\s\S]*?<\/p>/gi) ?? []
        const description = paragraphs
          .map((paragraph) => cleanText(paragraph))
          .find((paragraph) => paragraph.length > 40)
        if (description) parsedDescriptions.set(page.pageid, description)
      } catch (error) {
        console.warn(`Unable to extract a Fandom article introduction from ${host}.`, error)
      }
    }
    ))
  }

  return pages.map((page) => {
    const summary = summaries.get(page.pageid)
    return {
      ...page,
      extract: page.extract ?? summary?.abstract ?? parsedDescriptions.get(page.pageid),
      original: page.original ?? (summary?.thumbnail ? { source: summary.thumbnail } : undefined),
    }
  })
}

function isFandomCharacterTitle(title: string) {
  return !/^(?:Categor[ií]a|Category|Archivo|File):/i.test(title)
    && !/\/(?:Galer[ií]a|Gallery)$/i.test(title)
}

async function* fandomCategoryMembers(host: string, category: string) {
  const url = new URL(`https://${host}/es/api.php`)
  url.searchParams.set('action', 'query')
  url.searchParams.set('list', 'categorymembers')
  url.searchParams.set('cmtitle', category)
  url.searchParams.set('cmnamespace', '0')
  url.searchParams.set('cmlimit', '500')
  url.searchParams.set('format', 'json')
  url.searchParams.set('uselang', 'es')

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

async function searchTvMaze(query: string): Promise<CatalogResult[]> {
  const url = new URL('https://api.tvmaze.com/search/shows')
  url.searchParams.set('q', query)
  const data = tvMazeSearchResponseSchema.parse(await fetchJson(url.toString()))
  return data.slice(0, 15).map(({ show }) => makeResult({
    id: String(show.id),
    name: show.name,
    series: show.name,
    description: cleanText(show.summary),
    imageUrl: secureUrl(show.image?.original ?? show.image?.medium),
    source: 'tvmaze',
    sourceUrl: secureUrl(show.url),
  }))
}

async function searchCatalog(query: string, source: Exclude<CatalogSource, 'fandom'>, type: 'series' | 'character') {
  if (source === 'anilist') return searchAniList(query, type)
  if (source === 'mal') {
    if (type === 'character') {
      throw new Error('MyAnimeList searches series; use AniList to search characters.')
    }
    return searchMal(query)
  }
  if (type === 'character') {
    throw new Error('TVMaze searches series; use “Importar elenco” to add its characters.')
  }
  return searchTvMaze(query)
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
      throw new CatalogDatabaseError('No se pudo consultar el catálogo para evitar importar cartas duplicadas.')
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
  const existingIdentities = new Set(cards.map((card) => castIdentityKey(card.series_name, card.name)))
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
) {
  const host = parseFandomInput(hostInput).host
  const categories = requestedCategory
    ? [requestedCategory]
    : [
        'Categoría:Personajes',
        'Categoría:Personajes_principales',
        'Categoría:Personajes_secundarios',
        'Category:Characters',
      ]
  const selected: Array<{ pageid: number; title: string; result: CatalogResult }> = []
  for (const category of new Set(categories)) {
    for await (const member of fandomCategoryMembers(host, category)) {
      const pageUrl = new URL(`/wiki/${encodeURIComponent(member.title.replace(/ /g, '_'))}`, `https://${host}`)
      const result = makeResult({
        id: String(member.pageid),
        name: member.title,
        series,
        description: '',
        imageUrl: null,
        source: 'fandom',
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
    const details = await fandomPageDetails(host, pageBatch.map((page) => page.title))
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
  quantity: CharacterQuantity,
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
    const media = z.object({
      data: z.object({
        Media: z.object({
          characters: z.object({
            pageInfo: z.object({ hasNextPage: z.boolean() }),
            edges: z.array(z.object({
              role: z.string(),
              node: anilistCharacterSchema,
            })),
          }),
        }).nullable(),
      }),
    }).parse(payload).data.Media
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
  return z.object({
    data: z.object({ Media: z.object({ id: z.number() }).nullable() }),
  }).parse(payload).data.Media?.id ?? null
}

async function importJikanFallbackCharacters(
  malId: number,
  series: string,
  quantity: CharacterQuantity,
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
        imageUrl: secureUrl(character.images?.webp?.image_url ?? character.images?.jpg?.image_url),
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

  if (source === 'fandom') return importFandomCharacters(id, series, category, quantity, filter)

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
          character?.image?.original ?? character?.image?.medium
            ?? person.image?.original ?? person.image?.medium,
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

  if (source === 'mal') {
    const animeId = await findAniListAnimeIdByMal(Number(id))
    if (animeId !== null) return collectAniListCharacters(animeId, series, 'mal', quantity, filter)
    return importJikanFallbackCharacters(Number(id), series, quantity, filter)
  }

  return collectAniListCharacters(Number(id), series, 'anilist', quantity, filter)
}

export const catalogSearchRouter = Router()

catalogSearchRouter.get('/catalog/search', requireAdmin, async (request, response) => {
  const parsed = querySchema.safeParse(request.query)
  if (!parsed.success) {
    response.status(400).json({ error: 'A search term and valid source are required.' })
    return
  }

  try {
    const { q, source, type, wiki } = parsed.data
    if (source === 'fandom') {
      const wikis = await resolveFandomWikis(q, wiki)
      response.json({ results: [], wikis })
      return
    }
    if ((source === 'tvmaze' || source === 'mal') && type === 'character') {
      const provider = source === 'mal' ? 'MyAnimeList' : 'TVMaze'
      response.status(400).json({
        error: `${provider} searches series; use AniList to search characters.`,
      })
      return
    }
    const results = await searchCatalog(q, source, type)
    response.json({ results })
  } catch (error) {
    console.error(`Catalog search failed for source ${parsed.data.source}.`, error)
    const status = error instanceof CatalogProviderError ? error.statusCode : 502
    response.status(status).json({
      error: error instanceof Error ? error.message : 'The selected catalog source failed.',
      details: {
        source: parsed.data.source,
        retryAfter: error instanceof CatalogProviderError ? error.retryAfter : null,
      },
    })
  }
})

catalogSearchRouter.post('/catalog/cast', requireAdmin, async (request, response) => {
  const parsed = castImportSchema.safeParse(request.body)
  if (!parsed.success) {
    response.status(400).json({ error: 'A valid source, series ID, and series name are required.' })
    return
  }

  try {
    const { source, id, series, category, quantity, excludeKeys } = parsed.data
    const result = await importCast(source, id, series, category, quantity, excludeKeys)
    response.json(result)
  } catch (error) {
    console.error(`Catalog cast import failed for source ${parsed.data.source}.`, error)
    const status = error instanceof CatalogProviderError
      ? error.statusCode
      : error instanceof CatalogDatabaseError
        ? 500
        : 502
    response.status(status).json({
      error: error instanceof Error ? error.message : 'The selected catalog source failed.',
      details: {
        source: parsed.data.source,
        retryAfter: error instanceof CatalogProviderError ? error.retryAfter : null,
      },
    })
  }
})

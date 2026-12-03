const apiBaseUrl = import.meta.env.VITE_API_URL?.replace(/\/+$/, '') ?? ''
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim() ?? ''

export async function apiRequest<T>(
  path: string,
  token: string,
  options: RequestInit = {},
): Promise<T> {
  const response = await fetch(`${apiBaseUrl}${path}`, {
    ...options,
    headers: {
      accept: 'application/json',
      ...(supabaseAnonKey ? { apikey: supabaseAnonKey } : {}),
      ...(options.body ? { 'content-type': 'application/json' } : {}),
      ...options.headers,
      authorization: `Bearer ${token}`,
    },
  })

  const payload = (await response.json()) as { error?: string } & T
  if (!response.ok) {
    throw new Error(payload.error ?? `Request failed with status ${response.status}.`)
  }
  return payload
}

export async function apiBlobRequest(
  path: string,
  token: string,
  options: RequestInit = {},
): Promise<Blob> {
  const response = await fetch(`${apiBaseUrl}${path}`, {
    ...options,
    headers: {
      ...(supabaseAnonKey ? { apikey: supabaseAnonKey } : {}),
      ...options.headers,
      authorization: `Bearer ${token}`,
    },
  })

  if (!response.ok) {
    let message = `Request failed with status ${response.status}.`
    try {
      const payload = (await response.json()) as { error?: string }
      if (payload.error) message = payload.error
    } catch {
      // Ignore non-JSON error body
    }
    throw new Error(message)
  }
  return response.blob()
}

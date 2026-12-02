const apiBaseUrl = import.meta.env.VITE_API_URL?.replace(/\/+$/, '') ?? ''

export async function apiRequest<T>(
  path: string,
  token: string,
  options: RequestInit = {},
): Promise<T> {
  const response = await fetch(`${apiBaseUrl}${path}`, {
    ...options,
    headers: {
      accept: 'application/json',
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

const configuredBase = import.meta.env.VITE_API_BASE_URL || ''
const API_BASE_URL = configuredBase.trim().replace(/\/+$/, '')

/**
 * Sends requests to the local Vite proxy during development, or to the
 * deployed Flask backend when VITE_API_BASE_URL is configured at build time.
 * Credentials are included because Nova AI uses Flask session cookies.
 */
export function apiFetch(path, options = {}) {
  if (typeof path !== 'string') {
    throw new TypeError('apiFetch expects a URL path string.')
  }

  const normalizedPath = path.startsWith('/') ? path : `/${path}`
  const url = /^https?:\/\//i.test(path)
    ? path
    : `${API_BASE_URL}${normalizedPath}`

  return fetch(url, {
    ...options,
    credentials: 'include',
  })
}

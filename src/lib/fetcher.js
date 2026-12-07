import { parseMultistatus } from './parse-multistatus.js'

const TIMEOUT_MS = 20000
const PROPFIND_BODY = '<?xml version="1.0" encoding="utf-8"?><propfind xmlns="DAV:"><prop><resourcetype/></prop></propfind>'

/**
 * GET a file relative to baseUrl. Never throws.
 *
 * Distinguishes a real HTTP response (any status, including 404/403) from
 * a transport-level failure (DNS, connection refused, timeout, socket
 * reset). 5xx and 429 are normalized to transportError: true as well,
 * since the mirror answered but not usefully.
 */
export async function fetchRaw (baseUrl, relativePath) {
  const url = baseUrl + relativePath.replace(/^\/+/, '')
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)

  try {
    const response = await fetch(url, { signal: controller.signal })
    const body = await response.text()

    return {
      code: response.status,
      body,
      transportError: response.status >= 500 || response.status === 429
    }
  } catch {
    return { code: 0, body: '', transportError: true }
  } finally {
    clearTimeout(timer)
  }
}

/**
 * List a directory relative to baseUrl with a WebDAV PROPFIND Depth: 1.
 * Never throws. Any status other than 207/404, an unparsable body, or a
 * transport failure is a tool-side error, never "the directory is missing".
 */
export async function fetchDirectory (baseUrl, relativePath) {
  const url = baseUrl + relativePath.replace(/^\/+/, '')
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)

  try {
    const requestPath = new URL(url).pathname
    const response = await fetch(url, {
      method: 'PROPFIND',
      headers: {
        Depth: '1',
        'Content-Type': 'text/xml'
      },
      body: PROPFIND_BODY,
      signal: controller.signal
    })
    const body = await response.text()

    if (response.status === 404) {
      return { exists: false, items: [], transportError: false }
    }

    if (response.status !== 207) {
      return { exists: false, items: [], transportError: true }
    }

    const parsed = parseMultistatus(body, requestPath)

    if (!parsed) {
      return { exists: false, items: [], transportError: true }
    }

    if (!parsed.is_dir) {
      return { exists: false, items: [], transportError: false }
    }

    return { exists: true, items: parsed.items, transportError: false }
  } catch {
    return { exists: false, items: [], transportError: true }
  } finally {
    clearTimeout(timer)
  }
}

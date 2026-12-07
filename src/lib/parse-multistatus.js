const XML_ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }

const RESPONSE_PATTERN = /<(?:[\w.-]+:)?response\b[^>]*>([\s\S]*?)<\/(?:[\w.-]+:)?response>/g
const HREF_PATTERN = /<(?:[\w.-]+:)?href\b[^>]*>([\s\S]*?)<\/(?:[\w.-]+:)?href>/
const RESOURCETYPE_PATTERN = /<(?:[\w.-]+:)?resourcetype\b[^>]*>([\s\S]*?)<\/(?:[\w.-]+:)?resourcetype>/
const COLLECTION_PATTERN = /<(?:[\w.-]+:)?collection\b/

function decodeXmlEntities (value) {
  return value.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (match, entity) => {
    const key = entity.toLowerCase()

    if (key[0] === '#') {
      const code = key[1] === 'x' ? parseInt(key.slice(2), 16) : parseInt(key.slice(1), 10)

      try {
        return String.fromCodePoint(code)
      } catch {
        return match
      }
    }

    return XML_ENTITIES[key] ?? match
  })
}

function decodeSegment (segment) {
  try {
    return decodeURIComponent(segment)
  } catch {
    return segment
  }
}

function stripTrailingSlashes (path) {
  return path.replace(/\/+$/, '')
}

/**
 * Turn an href into an absolute path, keeping percent-encoding intact.
 * XML entities are decoded first; SVN does not percent-encode "&".
 */
function toPath (rawHref, requestPath) {
  const value = decodeXmlEntities(rawHref).trim()
  const path = value.split('#')[0].split('?')[0]

  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(path)) {
    try {
      return new URL(path).pathname
    } catch {
      return path
    }
  }

  if (path.startsWith('/')) {
    return path
  }

  try {
    return new URL(path, `http://svn.invalid${requestPath}`).pathname
  } catch {
    return path
  }
}

function samePath (left, right) {
  return decodeSegment(stripTrailingSlashes(left)) === decodeSegment(stripTrailingSlashes(right))
}

function nameOf (path, isDir) {
  const trimmed = stripTrailingSlashes(path)
  const segment = trimmed.slice(trimmed.lastIndexOf('/') + 1)
  const name = decodeSegment(segment)

  return isDir ? `${name}/` : name
}

/**
 * Parse a WebDAV multistatus response from a PROPFIND Depth: 1 request.
 * Returns null when the body has no response blocks or no entry for the
 * requested path, so callers can distinguish a broken body from an empty
 * directory. Namespace prefixes vary per response and are ignored.
 */
export function parseMultistatus (xml, requestPath) {
  if (typeof xml !== 'string' || typeof requestPath !== 'string') {
    return null
  }

  const request = requestPath.startsWith('/') ? requestPath : `/${requestPath}`
  const entries = []

  for (const match of xml.matchAll(RESPONSE_PATTERN)) {
    const block = match[1]
    const hrefMatch = HREF_PATTERN.exec(block)

    if (!hrefMatch) {
      continue
    }

    const resourcetype = RESOURCETYPE_PATTERN.exec(block)
    const isDir = Boolean(resourcetype && COLLECTION_PATTERN.test(resourcetype[1]))

    entries.push({ path: toPath(hrefMatch[1], request), isDir })
  }

  if (!entries.length) {
    return null
  }

  const selfIndex = entries.findIndex((entry) => samePath(entry.path, request))

  if (selfIndex === -1) {
    return null
  }

  const self = entries[selfIndex]
  const items = entries
    .filter((entry, index) => index !== selfIndex && !samePath(entry.path, request))
    .map((entry) => ({
      name: nameOf(entry.path, entry.isDir),
      href: entry.path,
      is_dir: entry.isDir
    }))
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))

  return { is_dir: self.isDir, items }
}

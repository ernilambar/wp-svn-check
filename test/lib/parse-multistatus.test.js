import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { parseMultistatus } from '../../src/lib/parse-multistatus.js'

const FIXTURE_PATH = fileURLToPath(new URL('../fixtures/akismet-trunk-propfind.xml', import.meta.url))

function entry (href, isDir = false, prefix = 'D') {
  const resourcetype = isDir
    ? `<${prefix}:resourcetype><${prefix}:collection/></${prefix}:resourcetype>`
    : `<${prefix}:resourcetype/>`

  return `<${prefix}:response><${prefix}:href>${href}</${prefix}:href><${prefix}:propstat><${prefix}:prop>${resourcetype}</${prefix}:prop><${prefix}:status>HTTP/1.1 200 OK</${prefix}:status></${prefix}:propstat></${prefix}:response>`
}

function multistatus (...entries) {
  return `<?xml version="1.0" encoding="utf-8"?><D:multistatus xmlns:D="DAV:">${entries.join('')}</D:multistatus>`
}

test('parses directories and files, excluding the self entry', () => {
  const xml = multistatus(
    entry('/p/trunk/', true),
    entry('/p/trunk/plugin.php'),
    entry('/p/trunk/includes/', true)
  )

  assert.deepEqual(parseMultistatus(xml, '/p/trunk/'), {
    is_dir: true,
    items: [
      { name: 'includes/', href: '/p/trunk/includes/', is_dir: true },
      { name: 'plugin.php', href: '/p/trunk/plugin.php', is_dir: false }
    ]
  })
})

test('excludes the self entry by href, not by position', () => {
  const xml = multistatus(
    entry('/p/trunk/a.php'),
    entry('/p/trunk/b.php'),
    entry('/p/trunk/', true)
  )

  const parsed = parseMultistatus(xml, '/p/trunk/')

  assert.deepEqual(parsed.items.map((item) => item.name), ['a.php', 'b.php'])
})

test('a file self entry reports is_dir false', () => {
  const xml = multistatus(entry('/p/trunk/a.php'))

  assert.deepEqual(parseMultistatus(xml, '/p/trunk/a.php'), {
    is_dir: false,
    items: []
  })
})

test('ignores namespace prefixes that vary per response', () => {
  const xml = `<g0:multistatus xmlns:g0="DAV:" xmlns:lp1="DAV:" xmlns:D="DAV:">
    <g0:response><g0:href>/p/</g0:href><g0:propstat><g0:prop><lp1:resourcetype><g0:collection/></lp1:resourcetype></g0:prop></g0:propstat></g0:response>
    <D:response><D:href>/p/file.txt</D:href><D:propstat><D:prop><lp1:resourcetype/></D:prop></D:propstat></D:response>
  </g0:multistatus>`

  assert.deepEqual(parseMultistatus(xml, '/p/'), {
    is_dir: true,
    items: [{ name: 'file.txt', href: '/p/file.txt', is_dir: false }]
  })
})

test('decodes percent-encoded names but keeps href encoded', () => {
  const xml = multistatus(
    entry('/p/trunk/', true),
    entry('/p/trunk/My%20Plugin.php'),
    entry('/p/trunk/issue%23one.txt')
  )

  assert.deepEqual(parseMultistatus(xml, '/p/trunk/'), {
    is_dir: true,
    items: [
      { name: 'My Plugin.php', href: '/p/trunk/My%20Plugin.php', is_dir: false },
      { name: 'issue#one.txt', href: '/p/trunk/issue%23one.txt', is_dir: false }
    ]
  })
})

test('decodes XML entities in hrefs', () => {
  const xml = multistatus(
    entry('/p/trunk/', true),
    entry('/p/trunk/a&amp;b.txt')
  )

  assert.deepEqual(parseMultistatus(xml, '/p/trunk/'), {
    is_dir: true,
    items: [{ name: 'a&b.txt', href: '/p/trunk/a&b.txt', is_dir: false }]
  })
})

test('a malformed percent escape does not throw', () => {
  const xml = multistatus(
    entry('/p/trunk/', true),
    entry('/p/trunk/100%.txt')
  )

  const parsed = parseMultistatus(xml, '/p/trunk/')

  assert.deepEqual(parsed.items, [
    { name: '100%.txt', href: '/p/trunk/100%.txt', is_dir: false }
  ])
})

test('sorts items by name', () => {
  const xml = multistatus(
    entry('/p/trunk/', true),
    entry('/p/trunk/zebra.php'),
    entry('/p/trunk/apple.php'),
    entry('/p/trunk/mango/', true)
  )

  assert.deepEqual(parseMultistatus(xml, '/p/trunk/').items.map((item) => item.name), [
    'apple.php',
    'mango/',
    'zebra.php'
  ])
})

test('returns null for malformed or empty bodies', () => {
  assert.equal(parseMultistatus('', '/p/trunk/'), null)
  assert.equal(parseMultistatus('<D:multistatus xmlns:D="DAV:"></D:multistatus>', '/p/trunk/'), null)
  assert.equal(parseMultistatus('not xml at all', '/p/trunk/'), null)
})

test('returns null when the self entry is absent', () => {
  const xml = multistatus(entry('/p/trunk/a.php'))

  assert.equal(parseMultistatus(xml, '/p/trunk/'), null)
})

test('parses a captured real multistatus response', () => {
  const xml = readFileSync(FIXTURE_PATH, 'utf8')
  const parsed = parseMultistatus(xml, '/akismet/trunk/')

  assert.equal(parsed.is_dir, true)
  assert.deepEqual(parsed.items.map((item) => item.name), [
    'LICENSE.txt',
    'abilities/',
    'akismet.php',
    'class-akismet-abilities.php',
    'readme.txt'
  ])
  assert.deepEqual(parsed.items.map((item) => item.is_dir), [false, true, false, false, false])
})

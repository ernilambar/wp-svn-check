import { test } from 'node:test'
import assert from 'node:assert/strict'
import { MockAgent, setGlobalDispatcher, getGlobalDispatcher } from 'undici'
import { fetchRaw, fetchDirectory } from '../../src/lib/fetcher.js'

const BASE_URL = 'https://plugins.svn.wordpress.org/hello-dolly/'

function withMockAgent (t) {
  const originalDispatcher = getGlobalDispatcher()
  const agent = new MockAgent()
  agent.disableNetConnect()
  setGlobalDispatcher(agent)

  t.after(() => setGlobalDispatcher(originalDispatcher))

  return agent.get('https://plugins.svn.wordpress.org')
}

function response (href, isDir = false) {
  const resourcetype = isDir
    ? '<lp1:resourcetype><D:collection/></lp1:resourcetype>'
    : '<lp1:resourcetype/>'

  return `<D:response><D:href>${href}</D:href><D:propstat><D:prop>${resourcetype}</D:prop><D:status>HTTP/1.1 200 OK</D:status></D:propstat></D:response>`
}

function multistatus (...responses) {
  return `<?xml version="1.0" encoding="utf-8"?><D:multistatus xmlns:D="DAV:">${responses.join('')}</D:multistatus>`
}

test('fetchRaw returns a real 200 response', async (t) => {
  withMockAgent(t)
    .intercept({ path: '/hello-dolly/readme.txt', method: 'GET' })
    .reply(200, '=== Hello Dolly ===')

  const result = await fetchRaw(BASE_URL, 'readme.txt')

  assert.deepEqual(result, { code: 200, body: '=== Hello Dolly ===', transportError: false })
})

test('fetchRaw returns a real 404 response, not a transport error', async (t) => {
  withMockAgent(t)
    .intercept({ path: '/hello-dolly/missing.txt', method: 'GET' })
    .reply(404, 'Not Found')

  const result = await fetchRaw(BASE_URL, 'missing.txt')

  assert.equal(result.code, 404)
  assert.equal(result.transportError, false)
})

test('fetchRaw treats a network error as a transport failure', async (t) => {
  withMockAgent(t)
    .intercept({ path: '/hello-dolly/readme.txt', method: 'GET' })
    .replyWithError(new Error('connection refused'))

  const result = await fetchRaw(BASE_URL, 'readme.txt')

  assert.deepEqual(result, { code: 0, body: '', transportError: true })
})

test('fetchRaw treats a timeout/AbortError as a transport failure', async (t) => {
  withMockAgent(t)
    .intercept({ path: '/hello-dolly/readme.txt', method: 'GET' })
    .replyWithError(Object.assign(new Error('aborted'), { name: 'AbortError' }))

  const result = await fetchRaw(BASE_URL, 'readme.txt')

  assert.deepEqual(result, { code: 0, body: '', transportError: true })
})

test('fetchRaw normalizes a 500 response to a transport failure', async (t) => {
  withMockAgent(t)
    .intercept({ path: '/hello-dolly/readme.txt', method: 'GET' })
    .reply(500, 'Internal Server Error')

  const result = await fetchRaw(BASE_URL, 'readme.txt')

  assert.equal(result.code, 500)
  assert.equal(result.transportError, true)
})

test('fetchRaw normalizes a 429 response to a transport failure', async (t) => {
  withMockAgent(t)
    .intercept({ path: '/hello-dolly/readme.txt', method: 'GET' })
    .reply(429, 'Too Many Requests')

  const result = await fetchRaw(BASE_URL, 'readme.txt')

  assert.equal(result.code, 429)
  assert.equal(result.transportError, true)
})

test('fetchDirectory sends PROPFIND with Depth: 1 and parses the multistatus', async (t) => {
  withMockAgent(t)
    .intercept({ path: '/hello-dolly/', method: 'PROPFIND', headers: { depth: '1' } })
    .reply(207, multistatus(
      response('/hello-dolly/', true),
      response('/hello-dolly/trunk/', true),
      response('/hello-dolly/readme.txt')
    ))

  const result = await fetchDirectory(BASE_URL, '')

  assert.deepEqual(result, {
    exists: true,
    items: [
      { name: 'readme.txt', href: '/hello-dolly/readme.txt', is_dir: false },
      { name: 'trunk/', href: '/hello-dolly/trunk/', is_dir: true }
    ],
    transportError: false
  })
})

test('fetchDirectory reports a file self entry as non-existent', async (t) => {
  withMockAgent(t)
    .intercept({ path: '/hello-dolly/hello.php', method: 'PROPFIND' })
    .reply(207, multistatus(response('/hello-dolly/hello.php')))

  const result = await fetchDirectory(BASE_URL, 'hello.php')

  assert.deepEqual(result, { exists: false, items: [], transportError: false })
})

test('fetchDirectory reports non-existence on a 404 response', async (t) => {
  withMockAgent(t)
    .intercept({ path: '/hello-dolly/nope/', method: 'PROPFIND' })
    .reply(404, 'Not Found')

  const result = await fetchDirectory(BASE_URL, 'nope/')

  assert.deepEqual(result, { exists: false, items: [], transportError: false })
})

test('fetchDirectory treats any status other than 207/404 as a transport failure', async (t) => {
  const pool = withMockAgent(t)

  for (const status of [200, 403, 405, 429, 500]) {
    pool.intercept({ path: `/hello-dolly/status-${status}/`, method: 'PROPFIND' })
      .reply(status, 'unexpected')

    const result = await fetchDirectory(BASE_URL, `status-${status}/`)

    assert.deepEqual(result, { exists: false, items: [], transportError: true }, `status ${status}`)
  }
})

test('fetchDirectory treats an unparsable 207 body as a transport failure', async (t) => {
  withMockAgent(t)
    .intercept({ path: '/hello-dolly/trunk/', method: 'PROPFIND' })
    .reply(207, 'not a multistatus document')

  const result = await fetchDirectory(BASE_URL, 'trunk/')

  assert.deepEqual(result, { exists: false, items: [], transportError: true })
})

test('fetchDirectory propagates transportError from a network failure', async (t) => {
  withMockAgent(t)
    .intercept({ path: '/hello-dolly/trunk/', method: 'PROPFIND' })
    .replyWithError(new Error('connection refused'))

  const result = await fetchDirectory(BASE_URL, 'trunk/')

  assert.deepEqual(result, { exists: false, items: [], transportError: true })
})

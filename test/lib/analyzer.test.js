import { test } from 'node:test'
import assert from 'node:assert/strict'
import { MockAgent, setGlobalDispatcher, getGlobalDispatcher } from 'undici'
import { analyze } from '../../src/lib/analyzer.js'

const SLUG = 'hello-dolly'
const BASE_PATH = `/${SLUG}`
const BASE_SVN_PATH = `/${SLUG}/`

const README_TXT = `=== Hello Dolly ===
Stable tag: 1.7.2
Requires at least: 5.5
Tested up to: 6.6
Requires PHP: 7.2

Description.
`

const PHP_HEADER = `<?php
/**
 * Plugin Name: Hello Dolly
 * Version: 1.7.2
 * Requires at least: 5.5
 * Requires PHP: 7.2
 */
`

function response (href, isDir = false) {
  const resourcetype = isDir
    ? '<lp1:resourcetype><D:collection/></lp1:resourcetype>'
    : '<lp1:resourcetype/>'

  return `<D:response><D:href>${href}</D:href><D:propstat><D:prop>${resourcetype}</D:prop><D:status>HTTP/1.1 200 OK</D:status></D:propstat></D:response>`
}

function directory (selfPath, children = []) {
  const entries = [response(selfPath, true)]

  for (const [name, isDir] of children) {
    entries.push(response(`${selfPath}${name}`, isDir))
  }

  return `<?xml version="1.0" encoding="utf-8"?><D:multistatus xmlns:D="DAV:">${entries.join('')}</D:multistatus>`
}

const ROOT_XML = directory(BASE_SVN_PATH, [['assets/', true], ['tags/', true], ['trunk/', true]])
const TRUNK_XML = directory(`${BASE_SVN_PATH}trunk/`, [['hello-dolly.php', false], ['readme.txt', false]])
const TAGS_XML = directory(`${BASE_SVN_PATH}tags/`, [['1.7.2/', true]])
const ASSETS_XML = directory(`${BASE_SVN_PATH}assets/`, [['banner-772x250.png', false], ['icon-128x128.png', false]])
const TAG_XML = directory(`${BASE_SVN_PATH}tags/1.7.2/`, [['hello-dolly.php', false], ['readme.txt', false]])

const DIRECTORY_PATHS = new Set(['', 'trunk/', 'tags/', 'assets/', 'tags/1.7.2/'])

const HEALTHY_RESPONSES = {
  '': [207, ROOT_XML],
  'trunk/': [207, TRUNK_XML],
  'trunk/readme.txt': [200, README_TXT],
  'trunk/hello-dolly.php': [200, PHP_HEADER],
  'tags/': [207, TAGS_XML],
  'assets/': [207, ASSETS_XML],
  'tags/1.7.2/': [207, TAG_XML],
  'tags/1.7.2/readme.txt': [200, README_TXT],
  'tags/1.7.2/hello-dolly.php': [200, PHP_HEADER]
}

function withMockAgent (t, pools = {}) {
  const originalDispatcher = getGlobalDispatcher()
  const agent = new MockAgent()
  agent.disableNetConnect()
  setGlobalDispatcher(agent)

  t.after(() => setGlobalDispatcher(originalDispatcher))

  pools.pluginApi = agent.get('https://api.wordpress.org')
  return agent.get('https://plugins.svn.wordpress.org')
}

function mockResponses (pool, overrides = {}, dropped = []) {
  const responses = { ...HEALTHY_RESPONSES, ...overrides }

  for (const path of dropped) {
    delete responses[path]
  }

  for (const [path, [code, body]] of Object.entries(responses)) {
    const isDirectory = DIRECTORY_PATHS.has(path)

    pool.intercept({
      path: `${BASE_PATH}/${path}`,
      method: isDirectory ? 'PROPFIND' : 'GET',
      ...(isDirectory ? { headers: { depth: '1' } } : {})
    }).reply(code, body)
  }
}

function section (report, id) {
  return report.sections.find((s) => s.id === id)
}

function check (report, sectionId, label) {
  return section(report, sectionId).checks.find((c) => c.label === label)
}

test('a healthy plugin passes every check', async (t) => {
  mockResponses(withMockAgent(t))

  const report = await analyze(SLUG)

  assert.equal(report.meta.error, undefined)
  assert.equal(report.meta.plugin_name, 'Hello Dolly')
  assert.equal(report.meta.plugin_file, 'hello-dolly.php')
  assert.equal(report.meta.stable_tag, '1.7.2')
  assert.equal(report.meta.trunk_version, '1.7.2')
  assert.deepEqual(report.summary, { pass: 22, warn: 0, fail: 0, info: 2 })
  assert.equal(check(report, 'trunk', 'Requires Plugins declared').status, 'info')
  assert.equal(check(report, 'stable_tag', 'Requires Plugins declared').status, 'info')
  assert.equal(check(report, 'assets', 'Banner image present').status, 'pass')
  assert.equal(check(report, 'assets', 'Icon image present').status, 'pass')
})

test('a stray file in the SVN root fails the unexpected-files check', async (t) => {
  const listing = directory(BASE_SVN_PATH, [
    ['assets/', true], ['tags/', true], ['trunk/', true], ['notes.txt', false]
  ])
  mockResponses(withMockAgent(t), { '': [207, listing] })

  const report = await analyze(SLUG)

  const rootCheck = check(report, 'root', 'No unexpected files/directories')
  assert.equal(rootCheck.status, 'fail')
  assert.match(rootCheck.detail, /notes\.txt/)
})

test('a loose file directly under tags/ fails the unexpected-files-at-tags check', async (t) => {
  const listing = directory(`${BASE_SVN_PATH}tags/`, [['1.7.2/', true], ['notes.txt', false]])
  mockResponses(withMockAgent(t), { 'tags/': [207, listing] })

  const report = await analyze(SLUG)

  const tagsCheck = check(report, 'root', 'No unexpected files at tags/')
  assert.equal(tagsCheck.status, 'fail')
  assert.match(tagsCheck.detail, /notes\.txt/)
})

test('a disallowed file extension in assets/ fails the unexpected-files check', async (t) => {
  const listing = directory(`${BASE_SVN_PATH}assets/`, [
    ['banner-772x250.png', false], ['icon-128x128.png', false], ['notes.txt', false]
  ])
  mockResponses(withMockAgent(t), { 'assets/': [207, listing] })

  const report = await analyze(SLUG)

  const assetsCheck = check(report, 'assets', 'No unexpected files/directories')
  assert.equal(assetsCheck.status, 'fail')
  assert.match(assetsCheck.detail, /notes\.txt/)
})

test('a blueprints/ dir in assets/ is allowed and reports blueprint.json presence', async (t) => {
  const listing = directory(`${BASE_SVN_PATH}assets/`, [
    ['banner-772x250.png', false], ['icon-128x128.png', false], ['blueprints/', true]
  ])
  mockResponses(withMockAgent(t), {
    'assets/': [207, listing],
    'assets/blueprints/blueprint.json': [200, '{}']
  })

  const report = await analyze(SLUG)

  assert.equal(check(report, 'assets', 'No unexpected files/directories').status, 'pass')
  const blueprintCheck = check(report, 'assets', 'blueprints/blueprint.json present')
  assert.equal(blueprintCheck.status, 'info')
  assert.match(blueprintCheck.detail, /Live Preview is active/)
})

test('a blueprints/ dir without blueprint.json reports it as optional but missing', async (t) => {
  const listing = directory(`${BASE_SVN_PATH}assets/`, [
    ['banner-772x250.png', false], ['icon-128x128.png', false], ['blueprints/', true]
  ])
  mockResponses(withMockAgent(t), {
    'assets/': [207, listing],
    'assets/blueprints/blueprint.json': [404, 'Not Found']
  })

  const report = await analyze(SLUG)

  const blueprintCheck = check(report, 'assets', 'blueprints/blueprint.json present')
  assert.equal(blueprintCheck.status, 'info')
  assert.match(blueprintCheck.detail, /Not found/)
})

test('a .zip file in trunk/ fails the trunk unexpected-zip check', async (t) => {
  const listing = directory(`${BASE_SVN_PATH}trunk/`, [
    ['hello-dolly.php', false], ['readme.txt', false], ['hello-dolly.zip', false]
  ])
  mockResponses(withMockAgent(t), { 'trunk/': [207, listing] })

  const report = await analyze(SLUG)

  const zipCheck = check(report, 'trunk', 'No unexpected .zip files')
  assert.equal(zipCheck.status, 'fail')
  assert.match(zipCheck.detail, /hello-dolly\.zip/)
})

test('a .zip file in the stable tag folder fails its unexpected-zip check', async (t) => {
  const listing = directory(`${BASE_SVN_PATH}tags/1.7.2/`, [
    ['hello-dolly.php', false], ['readme.txt', false], ['hello-dolly.zip', false]
  ])
  mockResponses(withMockAgent(t), { 'tags/1.7.2/': [207, listing] })

  const report = await analyze(SLUG)

  const zipCheck = check(report, 'stable_tag', 'No unexpected .zip files')
  assert.equal(zipCheck.status, 'fail')
  assert.match(zipCheck.detail, /hello-dolly\.zip/)
})

test('the trunk readme is picked from the listing, with no blind GETs', async (t) => {
  const listing = directory(`${BASE_SVN_PATH}trunk/`, [['README.md', false]])
  mockResponses(withMockAgent(t), {
    'trunk/': [207, listing],
    'trunk/README.md': [200, README_TXT]
  }, ['trunk/readme.txt'])

  const report = await analyze(SLUG)

  assert.equal(report.meta.error, undefined)
  assert.equal(check(report, 'trunk', 'readme.txt found').status, 'pass')
})

test('the tag readme is picked from the tag listing, with no blind GETs', async (t) => {
  const listing = directory(`${BASE_SVN_PATH}tags/1.7.2/`, [
    ['hello-dolly.php', false], ['README.md', false]
  ])
  mockResponses(withMockAgent(t), {
    'tags/1.7.2/': [207, listing],
    'tags/1.7.2/README.md': [200, README_TXT]
  }, ['tags/1.7.2/readme.txt'])

  const report = await analyze(SLUG)

  assert.equal(check(report, 'stable_tag', 'readme.txt found').status, 'pass')
})

test('a nonexistent slug reports not_found, not unreachable', async (t) => {
  const pool = withMockAgent(t)

  pool.intercept({ path: `${BASE_PATH}/trunk/`, method: 'PROPFIND' }).reply(404, 'Not Found')

  const report = await analyze(SLUG)

  assert.deepEqual(report, {
    slug: SLUG,
    meta: { error: 'not_found', svn_url: `https://plugins.svn.wordpress.org/${SLUG}/` },
    summary: { pass: 0, warn: 0, fail: 0, info: 0 },
    sections: []
  })
})

test('a transport failure on the trunk listing reports unreachable', async (t) => {
  const pool = withMockAgent(t)

  pool.intercept({ path: `${BASE_PATH}/trunk/`, method: 'PROPFIND' }).replyWithError(new Error('connection refused'))

  const report = await analyze(SLUG)

  assert.equal(report.meta.error, 'unreachable')
  assert.notEqual(report.meta.error, 'not_found')
})

test('a 403 on the trunk listing reports unreachable', async (t) => {
  const pool = withMockAgent(t)

  pool.intercept({ path: `${BASE_PATH}/trunk/`, method: 'PROPFIND' }).reply(403, 'Forbidden')

  const report = await analyze(SLUG)

  assert.equal(report.meta.error, 'unreachable')
})

test('an unparsable trunk listing reports unreachable', async (t) => {
  const pool = withMockAgent(t)

  pool.intercept({ path: `${BASE_PATH}/trunk/`, method: 'PROPFIND' }).reply(207, 'not a multistatus document')

  const report = await analyze(SLUG)

  assert.equal(report.meta.error, 'unreachable')
})

test('a 500 on tags/ aborts the run as unreachable, not a missing tags folder', async (t) => {
  mockResponses(withMockAgent(t), { 'tags/': [500, 'Internal Server Error'] })

  const report = await analyze(SLUG)

  assert.equal(report.meta.error, 'unreachable')
  assert.deepEqual(report.sections, [])
  assert.deepEqual(report.summary, { pass: 0, warn: 0, fail: 0, info: 0 })
})

test('a 429 on the trunk readme aborts the run as unreachable', async (t) => {
  mockResponses(withMockAgent(t), { 'trunk/readme.txt': [429, 'Too Many Requests'] })

  const report = await analyze(SLUG)

  assert.equal(report.meta.error, 'unreachable')
  assert.deepEqual(report.sections, [])
})

test('a 500 on a trunk PHP file aborts the run as unreachable', async (t) => {
  mockResponses(withMockAgent(t), { 'trunk/hello-dolly.php': [500, 'Internal Server Error'] })

  const report = await analyze(SLUG)

  assert.equal(report.meta.error, 'unreachable')
  assert.deepEqual(report.sections, [])
})

test('missing assets/ warns but does not fail other sections', async (t) => {
  mockResponses(withMockAgent(t), { 'assets/': [404, 'Not Found'] })

  const report = await analyze(SLUG)

  assert.equal(check(report, 'root', 'assets/ exists').status, 'warn')
  assert.equal(check(report, 'assets', 'Banner image present').status, 'info')
  assert.equal(check(report, 'assets', 'Icon image present').status, 'info')
  assert.equal(report.summary.fail, 0)
})

test('a missing main PHP file cascades warns through the trunk section', async (t) => {
  const listing = directory(`${BASE_SVN_PATH}trunk/`, [['readme.txt', false]])
  mockResponses(withMockAgent(t), { 'trunk/': [207, listing] })

  const report = await analyze(SLUG)

  assert.equal(report.meta.plugin_file, null)
  assert.equal(check(report, 'trunk', 'Main plugin PHP file found').status, 'warn')
  assert.equal(check(report, 'trunk', 'Version declared in PHP header').status, 'warn')
  assert.equal(check(report, 'trunk', 'Stable tag matches PHP version').status, 'warn')
  assert.equal(section(report, 'stable_tag').checks.length, 1)
})

test('a stable-tag/version mismatch fails the comparison check', async (t) => {
  const mismatchedPhp = PHP_HEADER.replace('Version: 1.7.2', 'Version: 1.7.0')
  mockResponses(withMockAgent(t), { 'trunk/hello-dolly.php': [200, mismatchedPhp] })

  const report = await analyze(SLUG)

  assert.equal(report.meta.trunk_version, '1.7.0')
  assert.equal(check(report, 'trunk', 'Stable tag matches PHP version').status, 'fail')
})

test('required plugins must exist in the WordPress.org plugin directory', async (t) => {
  const phpWithDependencies = PHP_HEADER.replace(
    'Requires PHP: 7.2',
    'Requires PHP: 7.2\n * Requires Plugins: existing-plugin, missing-plugin'
  )
  const pools = {}
  const pool = withMockAgent(t, pools)
  mockResponses(pool, { 'trunk/hello-dolly.php': [200, phpWithDependencies] })
  const apiPool = pools.pluginApi

  apiPool.intercept({ path: '/plugins/info/1.0/existing-plugin', method: 'GET' }).reply(200, 'plugin data')
  apiPool.intercept({ path: '/plugins/info/1.0/missing-plugin', method: 'GET' }).reply(404, 'Plugin not found')

  const report = await analyze(SLUG)

  assert.equal(report.meta.requires_plugins, 'existing-plugin, missing-plugin')
  assert.equal(check(report, 'trunk', 'Required plugin "existing-plugin" exists').status, 'pass')
  assert.equal(check(report, 'trunk', 'Required plugin "missing-plugin" exists').status, 'fail')
})

test('Requires Plugins is declared in both the trunk and stable tag blocks', async (t) => {
  const phpWithDependencies = PHP_HEADER.replace(
    'Requires PHP: 7.2',
    'Requires PHP: 7.2\n * Requires Plugins: existing-plugin'
  )
  const pools = {}
  const pool = withMockAgent(t, pools)
  mockResponses(pool, {
    'trunk/hello-dolly.php': [200, phpWithDependencies],
    'tags/1.7.2/hello-dolly.php': [200, phpWithDependencies]
  })
  pools.pluginApi.intercept({ path: '/plugins/info/1.0/existing-plugin', method: 'GET' }).reply(200, 'plugin data')

  const report = await analyze(SLUG)

  assert.equal(check(report, 'trunk', 'Requires Plugins declared').detail, 'existing-plugin')
  assert.equal(check(report, 'stable_tag', 'Requires Plugins declared').detail, 'existing-plugin')
})

test('a stable tag declared in readme but missing as a tag folder fails, skipping tag content checks', async (t) => {
  mockResponses(withMockAgent(t), { 'tags/1.7.2/': [404, 'Not Found'] })

  const report = await analyze(SLUG)

  assert.equal(check(report, 'stable_tag', 'tags/1.7.2/ exists').status, 'fail')
  assert.equal(section(report, 'stable_tag').checks.length, 1)
})

test('a malicious Stable tag is rejected by the path guard, not fetched', async (t) => {
  const maliciousReadme = README_TXT.replace('Stable tag: 1.7.2', 'Stable tag: ../../foo')
  mockResponses(withMockAgent(t), { 'trunk/readme.txt': [200, maliciousReadme] })

  const report = await analyze(SLUG)

  assert.equal(report.meta.stable_tag, null)
  assert.equal(check(report, 'trunk', 'Stable tag declared').status, 'fail')
  assert.equal(section(report, 'stable_tag'), undefined)
})

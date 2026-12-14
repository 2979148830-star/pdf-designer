const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const path = require('node:path')
let now = 10000
let calls = []
let denied = new Set(['cloud://missing'])
const moduleObject = { exports: {} }
const wxMock = { cloud: { async getTempFileURL({ fileList }) {
  calls.push(fileList)
  return { fileList: fileList.map(fileID => denied.has(fileID)
    ? { fileID, status: 1, errMsg: 'STORAGE_EXCEED_AUTHORITY' }
    : { fileID, status: 0, tempFileURL: 'https://example.test/' + fileID.slice(8) }) }
} } }
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../utils/theme-images.js'), 'utf8'), {
  module: moduleObject, wx: wxMock, console: { warn() {} }, Map, Set, Promise, Date: { now: () => now }
})
const loader = moduleObject.exports
;(async () => {
  const ids = Array.from({ length: 85 }, (_, i) => 'cloud://theme-' + i)
  await Promise.all([loader.load(ids), loader.load(ids)])
  assert.deepEqual(calls.map(batch => batch.length), [50, 35], 'deduplicate concurrent lifecycle loads, at most 50 per request')
  assert.match(loader.source(ids[0]), /^https:/)
  await loader.load(ids)
  assert.equal(calls.length, 2, 'fresh URLs are cached')
  await loader.load(['cloud://missing', ids[0]])
  assert(loader.failed('cloud://missing'))
  assert.equal(loader.source('cloud://missing'), '')
  assert.match(loader.source(ids[0]), /^https:/, 'one denied image does not block others')
  denied.clear()
  await loader.load(['cloud://missing'])
  assert(!loader.failed('cloud://missing'), 'retry recovers after permission changes')
  loader.markFailed(ids[0])
  assert.equal(loader.source(ids[0]), '')
  await loader.load([ids[0]])
  assert(!loader.failed(ids[0]), 'download failure can be retried with a fresh URL')
  now += 300001
  assert.equal(loader.source(ids[1]), '', 'expired URLs are not persisted or reused')
  await loader.load([ids[1]])
  assert.match(loader.source(ids[1]), /^https:/)
  wxMock.cloud.getTempFileURL = async () => { throw new Error('offline') }
  await loader.load(['cloud://offline'])
  assert(loader.failed('cloud://offline'), 'network failure resolves without unhandled rejection')

  const appearanceModule = { exports: {} }
  const appearanceSource = fs.readFileSync(path.join(__dirname, '../utils/appearance.js'), 'utf8')
  let releases = []
  let stored
  vm.runInNewContext(appearanceSource, {
    module: appearanceModule, wx: { ...wxMock, getStorageSync: () => stored, setStorageSync: (key, value) => { stored = value } },
    require(name) {
      if (name === './theme-images') return { source: id => id, failed: () => false, load: () => new Promise(resolve => releases.push(resolve)) }
      return require(path.join(__dirname, '../utils', name))
    }
  })
  const appearance = appearanceModule.exports
  const page = { route: 'pages/images/index', data: {}, setData(value) { Object.assign(this.data, value) } }
  stored = appearance.normalize(null)
  stored.imageStarterInitialized = true
  stored.pages.images = 'art-monet-lilies'
  appearance.applyToPage(page)
  stored.pages.images = 'art-vangogh-night'
  appearance.applyToPage(page)
  releases[1]()
  await new Promise(resolve => setImmediate(resolve))
  releases[0]()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(page.data.pageTheme.id, 'art-vangogh-night', 'older async loads cannot overwrite a newer theme selection')
  appearance.applyToPage(page)
  page._pageDisposed = true
  const before = JSON.stringify(page.data)
  releases[2]()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(JSON.stringify(page.data), before, 'unloaded pages are not updated')
  console.log('PASS: cloud batches, deduplication, URL expiry, permission retry, partial/network failure and lifecycle races')
})().catch(error => { console.error(error); process.exitCode = 1 })

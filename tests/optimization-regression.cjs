const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const root = path.resolve(__dirname, '..')
const tick = () => new Promise(resolve => setImmediate(resolve))
function deferred() { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b }); return { promise, resolve, reject } }
function load(file, dependencies, globals) {
  const context = Object.assign({ module: { exports: {} }, exports: {}, setTimeout, clearTimeout, console,
    require(name) { if (Object.hasOwn(dependencies, name)) return dependencies[name]; throw new Error(file + ': missing ' + name) }
  }, globals)
  vm.runInNewContext(fs.readFileSync(path.join(root, file), 'utf8'), context, { filename: file })
  return context.module.exports
}
function page(definition, data) {
  return Object.assign({}, definition, { data: Object.assign({}, definition.data, data), changes: [],
    setData(update, callback) { this.changes.push(update); Object.assign(this.data, update); if (callback) callback() }
  })
}

async function main() {
  const validation = require('../utils/pdf-validation')
  assert(validation.preparationError('pages/pdf-encrypt/index', { encrypted: true }))
  assert(!validation.preparationError('pages/change-password/index', { encrypted: true }))
  let toast = 0
  const selectedPage = { route: 'pages/pdf-encrypt/index', data: { file: null }, setData(update) { Object.assign(this.data, update) } }
  const wx = { showToast() { toast++ }, chooseMessageFile(options) { options.success({ tempFiles: [{ name: 'locked.pdf', path: '/locked.pdf', size: 123 }] }) },
    chooseImage(options) { options.success({ tempFilePaths: ['/legacy.jpg'] }) },
    getFileInfo(options) { options.success({ size: 456 }) } }
  const file = load('utils/file.js', {
    './constants': { MAX_FILE_SIZE: 50 * 1024 * 1024, MAX_IMAGE_FILE_SIZE: 10 * 1024 * 1024 },
    './api': { ensureUploaded: async source => Object.assign({}, source, { fileId: 'id', encrypted: true, pageCount: 1, pages: [{ number: 1 }] }) },
    './upload-progress': { begin() {}, update() {}, clear() {} }, './unprocessed': { add() {} },
    './pdf-selection': require('../utils/pdf-selection'), './pdf-metadata': { readPdfMetadata: async () => null }, './pdf-validation': validation
  }, { wx, getCurrentPages: () => [selectedPage] })
  await file.choosePdf(1)
  assert(selectedPage.data.file.prepareError, 'Encrypted file must remain visibly invalid on encryption page')
  const legacy = await file.chooseImages(1)
  assert.equal(legacy.length, 1); assert.equal(legacy[0].path, '/legacy.jpg'); assert.equal(legacy[0].size, 456)
  assert.equal(file.validateFile({ name: 'x.pdf', size: 11 * 1024 * 1024 }, ['pdf'], 10 * 1024 * 1024).message, '文件不能超过10MB')
  let definition, pending = { file: { type: 'pdf', encrypted: true, pageCount: 1, pages: [{ number: 1 }] } }, submitted = 0
  const share = load('utils/share.js', {
    './constants': { TOOL_GROUPS: [] }, './unprocessed': { pendingForCurrentRoute: () => pending, consumePending() { pending = null } },
    './appearance': { applyToPage() {} }, './pdf-selection': require('../utils/pdf-selection'), './pdf-validation': validation
  }, { wx, Page(value) { definition = value } })
  share({ data: { file: null }, submit() { submitted++ } })
  const restored = page(definition); restored.route = 'pages/pdf-encrypt/index'; restored.onLoad({}); restored.submit()
  assert(restored.data.file.prepareError); assert.equal(submitted, 0)
  console.log('PDF_VALIDATION_PICKER_PASS: selected/restored encryption guard, legacy image paths and size, custom size limit')

  const old = deferred(), current = deferred(); let call = 0
  load('pages/result/index.js', {
    '../../utils/share': value => { definition = value }, '../../utils/api': { getTaskStatus: () => (++call === 1 ? old.promise : current.promise), downloadResult: async () => ({ files: [{ name: 'result.pdf', path: '/result' }] }) },
    '../../utils/analytics': {}, '../../utils/result-reward-ad': { isEnabled: () => false }, '../../utils/image-result': { isImage: () => false },
    '../../utils/saved-results': { taskFiles: () => [], find: () => null }
  }, { wx })
  const result = page(definition, { taskId: 'task' }); const first = result.loadResult(); const second = result.loadResult()
  current.resolve({ label: 'current' }); await second; old.resolve({ label: 'old' }); await first
  assert.equal(result.data.task.label, 'current', 'Older request must not overwrite newer result')
  const afterLeave = deferred()
  load('pages/result/index.js', {
    '../../utils/share': value => { definition = value }, '../../utils/api': { getTaskStatus: () => afterLeave.promise, downloadResult: async () => ({ files: [{ name: 'x.pdf' }] }) },
    '../../utils/analytics': {}, '../../utils/result-reward-ad': { isEnabled: () => false }, '../../utils/image-result': { isImage: () => false },
    '../../utils/saved-results': { taskFiles: () => [], find: () => null }
  }, { wx })
  const left = page(definition, { taskId: 'task' }); const loading = left.loadResult(); left._pageDisposed = true
  afterLeave.resolve({ status: 'success' }); await loading; assert.equal(left.changes.length, 1)
  const feedbackRequest = deferred(); let records = {}, navigations = 0
  const feedbackWx = { getStorageSync: key => records[key], setStorageSync: (key, value) => { records[key] = value }, navigateTo() { navigations++ } }
  load('pages/feedback/index.js', {
    '../../utils/share': value => { definition = value }, '../../utils/api': { submitFeedback: () => feedbackRequest.promise }, '../../utils/analytics': { track() {} }, '../../config/app': { VERSION: 'test' }
  }, { wx: feedbackWx })
  const feedback = page(definition, { description: '这是问题描述' }); const sending = feedback.submit(); await tick(); feedback._pageDisposed = true
  feedbackRequest.resolve({ feedbackId: 'saved-id' }); await sending
  assert.equal(navigations, 0); assert.equal(records['pdf-toolbox-feedback'][0].feedbackId, 'saved-id'); assert.equal(feedback.changes.length, 1)
  console.log('LIFECYCLE_PASS: stale/unloaded result requests ignored; completed feedback retained without navigating')

  const downloads = []; let inFlight = 0, maximum = 0
  const preview = load('utils/page-preview.js', { './api': { BASE_URL: '', downloadToTemp(info) { const item = deferred(); downloads.push(item); inFlight++; maximum = Math.max(maximum, inFlight); return item.promise.finally(() => { inFlight-- }) } } })
  const a = preview.load('/files/a/thumbnail/1'), duplicate = preview.load('/files/a/thumbnail/1'), b = preview.load('/files/b/thumbnail/1'), c = preview.load('/files/c/thumbnail/1')
  assert.equal(a, duplicate); await tick(); assert.equal(downloads.length, 2)
  downloads[0].resolve({ tempFilePath: '/a.jpg' }); downloads[1].resolve({ tempFilePath: '/b.jpg' }); await tick(); assert.equal(downloads.length, 3)
  downloads[2].resolve({ tempFilePath: '/c.jpg' }); await Promise.all([a, b, c]); assert.equal(maximum, 2)
  assert.equal(await preview.load('cloud://old/page.jpg'), 'cloud://old/page.jpg')
  let component; const stale = deferred(), fresh = deferred()
  load('components/page-preview/index.js', { '../../utils/page-preview': { load: source => source === 'old' ? stale.promise : fresh.promise } }, { Component(value) { component = value } })
  const subject = page(Object.assign({}, component.methods), { src: 'old', lazy: false }); subject._attached = true; subject.triggerEvent = () => {}
  subject.prepare(); subject.data.src = 'fresh'; subject.prepare(); fresh.resolve('/fresh.jpg'); await tick(); stale.resolve('/stale.jpg'); await tick()
  assert.equal(subject.data.imagePath, '/fresh.jpg')
  subject._attached = false; subject._generation++; const changes = subject.changes.length; await tick(); assert.equal(subject.changes.length, changes)
  const observed = []; let loads = 0
  const lazy = page(Object.assign({}, component.methods), { src: 'fresh', lazy: true }); lazy._attached = true; lazy.triggerEvent = () => {}; lazy.load = () => { loads++ }
  lazy.createIntersectionObserver = () => {
    const observer = { disconnect() {}, relativeToViewport() { return observer }, observe(selector, callback) { observed.push(callback) } }
    return observer
  }
  lazy.prepare(); lazy.prepare(); observed[0]({ intersectionRatio: 1 }); assert.equal(loads, 0)
  observed[1]({ intersectionRatio: 1 }); observed[1]({ intersectionRatio: 1 }); assert.equal(loads, 1)
  console.log('PREVIEW_QUEUE_PASS: two downloads, deduplication, legacy source compatibility, stale component reply ignored')

  const storage = {}, paths = new Set(['/user/unrelated.pdf']); let saves = 0, refuseDelete = ''
  const cacheWx = { getStorageSync: key => storage[key], setStorageSync: (key, value) => { storage[key] = value },
    getFileSystemManager: () => ({ accessSync(path) { if (!paths.has(path)) throw new Error('missing') } }),
    saveFile(options) { const savedFilePath = '/user/saved-' + (++saves); paths.add(savedFilePath); options.success({ savedFilePath }) },
    removeSavedFile(options) { if (options.filePath === refuseDelete) return options.fail(new Error('busy')); paths.delete(options.filePath); options.success({}) }
  }
  const saved = load('utils/saved-results.js', {}, { wx: cacheWx })
  await saved.save('task', { index: 0, name: 'a.pdf' }, { tempFilePath: '/tmp/a.pdf' })
  await saved.save('task', { index: 0, name: 'a.pdf' }, { tempFilePath: '/tmp/a.pdf' })
  await saved.save('task', { index: 1, name: 'b.pdf' }, { tempFilePath: '/tmp/b.pdf' })
  assert.equal(saves, 2); assert.equal(saved.tasks()[0].count, 2)
  const reloaded = load('utils/saved-results.js', {}, { wx: cacheWx }); assert.equal(reloaded.taskFiles('task').length, 2)
  paths.delete('/user/saved-1'); assert.equal(reloaded.list().length, 1); assert(paths.has('/user/unrelated.pdf'))
  await Promise.all([saved.save('second', { index: 0, name: 'c.pdf' }, {}), saved.save('second', { index: 0, name: 'c.pdf' }, {})])
  assert.equal(saves, 3, 'Concurrent saves must create only one cached file')
  refuseDelete = '/user/saved-2'; assert.equal((await saved.removeTask('task')).failed, 1); assert(saved.find('task', 1))
  refuseDelete = ''; assert.equal((await saved.removeTask('task')).removed, 1); assert.equal(saved.taskFiles('task').length, 0)
  assert(saved.find('second', 0)); assert(paths.has('/user/unrelated.pdf'))
  console.log('SAVED_RESULTS_PASS: persistent lookup, serial/concurrent deduplication, retryable removal, unrelated files preserved')

  let downloadsForBatch = 0
  load('pages/files/index.js', {
    '../../utils/share': value => { definition = value }, '../../utils/top-safe-area': {}, '../../utils/task': {}, '../../utils/analytics': {},
    '../../utils/api': { downloadResult: async () => ({ files: [{ name: 'a.pdf' }, { name: 'b.pdf' }] }), downloadToTemp: async info => { downloadsForBatch++; return info } },
    '../../utils/result-navigation': {}, '../../utils/unprocessed': {}, '../../utils/image-tools': { IMAGE_TOOLS: [] }, '../../utils/saved-results': saved
  }, { wx: cacheWx })
  const filesPage = page(definition)
  await filesPage.saveTaskResults({ id: 'batch' }); await filesPage.saveTaskResults({ id: 'batch' })
  assert.equal(downloadsForBatch, 2); assert.equal(saved.taskFiles('batch').length, 2)
  console.log('FILES_BATCH_CACHE_PASS: batch results indexed, repeated download uses saved files')

  let deletes = 0, ready = false
  const cloudWx = { getStorageSync: () => 'existing-token', cloud: {
    uploadFile(options) { options.success({ fileID: 'cloud://test/upload.pdf' }) },
    getTempFileURL: async () => ({ fileList: [{ tempFileURL: 'https://test.tcb.qcloud.la/file.pdf' }] }),
    deleteFile: async () => { deletes++ },
    callContainer(options) {
      if (options.path === '/files/register') options.success({ statusCode: 202, data: { success: true, data: { fileId: 'id', registrationStatus: 'pending' } } })
      else if (options.path === '/files/id') options.success(ready ? { statusCode: 200, data: { success: true, data: { fileId: 'id', registrationStatus: 'ready' } } } : { statusCode: 503, data: { success: false, error: { code: 'HTTP_503', message: 'busy' } } })
      else if (options.path === '/health') options.success({ statusCode: 200, data: { success: true, data: { capabilityVersion: 1, imageToolCount: 20, imageCutoutModelReady: true, capabilities: { status: 'ready', office: {}, ocrLanguages: ['eng'] } } } })
      else throw new Error(options.path)
    }
  } }
  const api = load('utils/api.js', { '../config/app': { CLOUD_MODE: true, CLOUD_ENV_ID: 'test', CLOUD_SERVICE: 'test' },
    './identity': { getInstallationId: () => 'owner' }, './download-cache': {}, './image-tools': { IMAGE_TOOLS: [{ key: 'image-ocr' }] }
  }, { wx: cloudWx, setTimeout: callback => { Promise.resolve().then(callback); return 1 } })
  await assert.rejects(api.uploadFile({ path: '/file.pdf', name: 'file.pdf', type: 'pdf', size: 100 })); assert.equal(deletes, 0)
  ready = true; await api.uploadFile({ path: '/file.pdf', name: 'file.pdf', type: 'pdf', size: 100 }); assert.equal(deletes, 1)
  await assert.rejects(api.ensureToolAvailable('image-ocr', { language: 'zh' }), /识别服务/)
  await api.ensureToolAvailable('image-ocr', { language: 'en' })
  await api.ensureToolAvailable('delete-pages', {})
  console.log('CLOUD_PREPARATION_PASS: pending source retained; completed source cleaned; OCR capability preflight')

  global.wx = { getStorageSync() {}, setStorageSync() {} }
  const appearance = require('../utils/appearance')
  const themes = require('../utils/theme-images')
  const images = appearance.PRESETS.filter(item => item.image)
  assert.equal(images.length, 85)
  for (const item of images) assert(fs.existsSync(path.join(root, themes.previewSource(item.image))), item.id)
  assert(images.every(item => themes.previewSource(item.image).startsWith('/assets/theme-previews/')))
  console.log('THEME_PREVIEWS_PASS: all 85 backgrounds have bundled small previews')
}
main().catch(error => { console.error(error); process.exitCode = 1 })

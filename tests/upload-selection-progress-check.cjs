const assert = require('node:assert/strict'), fs = require('node:fs'), vm = require('node:vm'), path = require('node:path')
const root = path.resolve(__dirname, '..'), app = { globalData: {} }
let page = { route: 'pages/compress-pdf/index', data: { file: { preparing: true } } }
const progressModule = { exports: {} }
vm.runInNewContext(fs.readFileSync(path.join(root, 'utils/upload-progress.js'), 'utf8'), {
  module: progressModule, getApp: () => app, getCurrentPages: () => [page]
})
const progress = progressModule.exports
const job = progress.begin('upload', { scope: page.route, phase: 'selection' })
progress.update(70, 'uploading', job)
assert.equal(progress.currentForPage().phase, 'selection')
assert.equal(progress.currentForPage().scope, page.route)
let definition
function component(name) {
  vm.runInNewContext(fs.readFileSync(path.join(root, 'components', name, 'index.js'), 'utf8'), {
    Component(value) { definition = value }, require() { return progress }, setInterval() {}, clearInterval() {}
  })
  return { ...definition.methods, data: { ...definition.data, disabled: false, loading: false },
    setData(value) { Object.assign(this.data, value) }, triggerEvent(name) { this.events.push(name) }, events: [] }
}
const action = component('bottom-action'), picker = component('upload-box')
action.syncUploadProgress(); picker.syncUploadProgress()
assert.equal(action.data.preparationLocked, true)
action.handleSubmit(); picker.choose()
assert.equal(action.events.length, 0); assert.equal(picker.events.length, 0)
page.data.file = null
action.syncUploadProgress(); picker.syncUploadProgress()
assert.equal(action.data.preparationLocked, false, 'removed file cannot lock a new selection')
assert.equal(picker.data.uploadProgress, -1)
picker.choose(); assert.equal(picker.events[0], 'choose')
page.data.file = { preparing: true }; page.route = 'pages/images/index'
assert.equal(progress.currentForPage(), null, 'old PDF upload cannot block another page')
page.route = 'pages/compress-pdf/index'; page.data.file = { preparing: false }
assert.equal(progress.currentForPage(), null, 'ready file must unlock even before the request finally callback')
progress.clear(job)
const processing = progress.begin('processing')
assert.equal(progress.currentForPage().active, true, 'processing progress remains available')
progress.clear(processing)

let pickedOptions, compressions = 0
const fileModule = { exports: {} }, wx = {
  chooseMedia(options) { pickedOptions = options; options.success({ tempFiles: [{ tempFilePath: '/sample.jpg', size: 5 * 1024 * 1024 }] }) },
  compressImage(options) { compressions++; options.success({ tempFilePath: '/compressed.jpg' }) },
  getFileInfo(options) { options.success({ size: 1024 }) }
}
vm.runInNewContext(fs.readFileSync(path.join(root, 'utils/file.js'), 'utf8'), {
  module: fileModule, wx, require(name) {
    if (name === './constants') return require('../utils/constants')
    return {}
  }
})
;(async () => {
  const files = await fileModule.exports.chooseImages(1)
  assert.equal(pickedOptions.sizeType[0], 'original')
  assert.equal(files[0].path, '/sample.jpg'); assert.equal(compressions, 0)
  const compressed = await fileModule.exports.chooseImages(1, { original: false })
  assert.equal(compressed[0].path, '/compressed.jpg'); assert.equal(compressions, 1)
  console.log('PASS: selection progress scopes, removal/reselection unlock, ready unlock, submit protection, immediate original image selection')
})().catch(error => { console.error(error); process.exitCode = 1 })

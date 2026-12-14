const assert = require('node:assert/strict'), fs = require('node:fs'), vm = require('node:vm'), path = require('node:path')
const root = path.resolve(__dirname, '..')
const pdfSelection = require('../utils/pdf-selection')
const defer = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no }); return { promise, resolve, reject } }
const tick = () => new Promise(resolve => setImmediate(resolve))
let active, pickerFiles = [], uploads = [], records = [], toasts = [], metadataReads = []
const readPdfMetadata = file => { const job = defer(); metadataReads.push({ ...job, file }); return job.promise }
const api = { MOCK_MODE: false, ensureUploaded(file, progress) { const job = defer(); uploads.push({ ...job, file, progress }); return job.promise } }
const local = (name = 'lecture.pdf') => ({ name, path: '/tmp/' + name, size: 7669083 })
const complete = (file, encrypted = false) => ({ ...file, fileId: 'uploaded-' + file.name, encrypted, pageCount: 137, pages: Array.from({ length: 137 }, (_, i) => ({ number: i + 1, thumbnailUrl: '/preview/' + i, width: 595, height: 842 })) })
const wx = { chooseMessageFile(options) { options.success({ tempFiles: pickerFiles }) }, showToast(value) { toasts.push(value.title) }, showModal(options) { options.success({ confirm: true }); if(options.complete) options.complete() } }
const fileModule = { exports: {} }
vm.runInNewContext(fs.readFileSync(path.join(root, 'utils/file.js'), 'utf8'), { module: fileModule, wx, getCurrentPages: () => active ? [active] : [], require(name) {
  if(name === './api') return api
  if(name === './pdf-selection') return pdfSelection
  if(name === './pdf-metadata') return { readPdfMetadata }
  if(name === './upload-progress') return { begin() { return 'test-progress' }, update() {}, clear() {} }
  if(name === './unprocessed') return { add(file) { records.push(file) } }
  return require(path.join(root, 'utils', name.replace('./','')))
} })
const fileUtils = fileModule.exports
function loadPage(route) {
  let definition
  vm.runInNewContext(fs.readFileSync(path.join(root, 'pages', route, 'index.js'), 'utf8'), { wx, require(name) {
    if(name.endsWith('/share')) return value => definition = value
    if(name.endsWith('/file')) return fileUtils
    if(name.endsWith('/workflow')) return { submitTask() {} }
    if(name.endsWith('/analytics')) return { track() {} }
    if(name.endsWith('/unprocessed')) return { removeByFiles() {} }
    return require(path.join(root, 'utils', path.basename(name)))
  } })
  return { ...definition, route: 'pages/' + route + '/index', data: JSON.parse(JSON.stringify(definition.data)), setData(value, callback) { Object.assign(this.data, value); if(callback) callback() } }
}
;(async () => {
  const routes = fs.readdirSync(path.join(root,'pages')).filter(route => {
    const entry = path.join(root,'pages',route,'index.js')
    return fs.existsSync(entry) && /await choosePdf\(/.test(fs.readFileSync(entry,'utf8'))
  })
  for(const route of routes) {
    active = loadPage(route); pickerFiles = [local(route + '.pdf')]
    const method = route === 'pdf-merge' ? 'addFiles' : active.choosePdfFile ? 'choosePdfFile' : 'choose'
    const choosing = active[method](); await tick()
    const visible = active.data.file || active.data.files[0]
    assert.equal(visible.name, pickerFiles[0].name, route + ' must show selection before upload finishes')
    assert.equal(visible.preparing, true, route)
    assert.equal(pdfSelection.blocked(active), true)
    if(Array.isArray(active.data.pages)) assert.equal(active.data.pages.length, 0, 'no fictitious one-page preview: ' + route)
    metadataReads.at(-1).resolve({ pageCount: 137, pages: Array.from({ length: 137 }, (_, index) => ({ number: index + 1 })) })
    await tick()
    assert.equal((active.data.file || active.data.files[0]).pageCount, 137, route + ' displays real local page count before upload completes')
    assert.equal((active.data.file || active.data.files[0]).preparing, true, 'knowing page count does not imply server readiness')
    if(Array.isArray(active.data.pages)) assert.equal(active.data.pages.length, 137, route + ' shows numbered page controls before the upload finishes')
    if(route === 'page-sort') active.move(0, 2)
    if(route === 'page-rotate') { active.selectPage({ detail: { number: 3 } }); active.rotate({ currentTarget: { dataset: { angle: 90 } } }) }
    if(route === 'pdf-split') active.toggleSplit({ detail: { number: 5 } })
    if(route === 'page-crop') { active.setScope({ currentTarget: { dataset: { scope: 'selected' } } }); active.selectPage({ detail: { number: 3 } }); active.setData({ cropWidth: 320 }) }
    if(route === 'text-watermark') { active.setPreviewPage(3); active.setData({ watermarks: active.data.watermarks.map((mark, i) => ({ ...mark, text: i === 0 ? '设置保留' : mark.text })) }) }
    if(route === 'duplicate-pages') active.setData({ pages: '2,5' })
    if(route === 'insert-blank-pages') active.setData({ page: '5' })
    if(route === 'pdf-permissions') active.setData({ currentPassword: 'keep-input' })
    if(route === 'pdf-to-long-image') active.setData({ range: '2-5' })
    const job = uploads.at(-1); job.progress({ progress: 100, stage:'registering' })
    assert.match((active.data.file || active.data.files[0]).preparationStage, /读取页面/)
    job.resolve(complete(job.file, ['pdf-decrypt','change-password'].includes(route)))
    await choosing
    assert.equal(pdfSelection.blocked(active), false, route + ' must become ready')
    assert.equal((active.data.file || active.data.files[0]).pageCount, 137, route)
    if(route === 'pdf-merge') assert.equal(active.data.files.length, 1, 'merge does not duplicate early-visible files')
    if(Array.isArray(active.data.pages)) assert.equal(active.data.pages.length, 137, route + ' restores page controls')
    if(route === 'page-sort') assert.equal(active.data.pages.slice(0, 3).map(p => p.number).join(','), '2,3,1', 'preview completion preserves sorting')
    if(route === 'page-rotate') { assert.equal(active.data.pages[2].rotation, 90); assert.equal(active.data.activePage, 3) }
    if(route === 'pdf-split') { assert.equal(active.data.splitPoints.join(','), '5'); assert.equal(active.data.pages[4].splitAfter, true) }
    if(route === 'page-crop') { assert.equal(active.data.selectedPages.join(','), '1,3'); assert.equal(active.data.activePage, 3); assert.equal(active.data.cropWidth, 320) }
    if(route === 'text-watermark') { assert.equal(active.data.activePage, 3); assert.equal(active.data.watermarks[0].text, '设置保留') }
    if(route === 'duplicate-pages') assert.equal(active.data.pages, '2,5')
    if(route === 'insert-blank-pages') assert.equal(active.data.page, '5')
    if(route === 'pdf-permissions') assert.equal(active.data.currentPassword, 'keep-input')
    if(route === 'pdf-to-long-image') assert.equal(active.data.range, '2-5')
  }
  assert(routes.length >= 18)
  console.log('PASS: all ' + routes.length + ' PDF page entry points display local files before preparation and restore actual page metadata')

  // Conversion/OCR entry points already select locally and upload only on submit.
  let workflowDefinition
  const { TOOLS } = require('../utils/constants')
  vm.runInNewContext(fs.readFileSync(path.join(root, 'components/upload-workflow/index.js'), 'utf8'), {
    Component(value) { workflowDefinition = value }, wx, require(name) {
      if(name.endsWith('/file')) return fileUtils
      if(name.endsWith('/constants')) return { TOOLS }
      if(name.endsWith('/analytics')) return { track() {} }
      if(name.endsWith('/ads')) return { enabled: false }
      return {}
    }
  })
  let converters = 0
  for(const route of fs.readdirSync(path.join(root, 'pages'))) {
    const view = path.join(root, 'pages', route, 'index.wxml')
    if(!fs.existsSync(view)) continue
    const match = fs.readFileSync(view, 'utf8').match(/<upload-workflow tool-key="([^"]+)"/)
    if(!match || !TOOLS[match[1]].accept.includes('pdf')) continue
    const owner = { ...workflowDefinition.methods, data: { ...workflowDefinition.data, toolKey: match[1], config: TOOLS[match[1]] }, setData(value) { Object.assign(this.data, value) } }
    pickerFiles = [local(route + '.pdf')]
    const previousUploads = uploads.length
    await owner.choose()
    metadataReads.at(-1).resolve({ pageCount: 137, pages: Array.from({ length: 137 }, (_, index) => ({ number: index + 1 })) })
    await tick()
    assert.equal(owner.data.file.name, pickerFiles[0].name)
    assert.equal(owner.data.file.pageCount, 137, 'converters also display the page count without uploading')
    assert.equal(owner.data.state, 'ready')
    assert.equal(uploads.length, previousUploads, 'converter selection must not wait for a cloud upload')
    converters++
  }
  assert.equal(converters, 9)
  console.log('PASS: all 9 shared PDF conversion/OCR/privacy entry points display locally without an upload wait')

  active=loadPage('pdf-merge'); pickerFiles=[local('first.pdf'), local('second.pdf')]
  const merging=active.addFiles(); await tick()
  const first=uploads.at(-1); active.moveAt(0,1)
  first.resolve(complete(first.file)); await tick()
  const second=uploads.at(-1); second.resolve(complete(second.file)); await merging
  assert.equal(active.data.files.map(file=>file.name).join(','),'second.pdf,first.pdf')
  assert(active.data.files.every(file=>file.fileId && !file.preparing))

  active=loadPage('pdf-merge'); pickerFiles=[local('removed-merge.pdf')]
  const discardedMerge=active.addFiles(); await tick(); const discardedJob=uploads.at(-1)
  active.remove({ currentTarget: { dataset: { id: active.data.files[0].id } } })
  pickerFiles=[local('replacement-merge.pdf')]; const replacementMerge=active.addFiles(); await tick(); const replacementJob=uploads.at(-1)
  assert.equal(active.data.files[0].name, 'replacement-merge.pdf', 'removed pending merge file must not block replacement')
  discardedJob.resolve(complete(discardedJob.file)); await discardedMerge
  replacementJob.resolve(complete(replacementJob.file)); await replacementMerge
  assert.equal(active.data.files.length, 1)
  assert.equal(active.data.files[0].name, 'replacement-merge.pdf')

  active=loadPage('compress-pdf'); pickerFiles=[local('removed.pdf')]
  const removing=active.choose(); await tick(); const removed=uploads.at(-1)
  active.remove(); removed.resolve(complete(removed.file)); await removing
  assert.equal(active.data.file,null, 'late result does not restore removed file')

  active=loadPage('page-sort'); pickerFiles=[local('old.pdf')]
  const oldSelection=active.choose(); await tick(); const old=uploads.at(-1)
  pickerFiles=[local('new.pdf')]; const newSelection=active.choose(); await tick(); const newer=uploads.at(-1)
  old.resolve(complete(old.file)); await oldSelection
  assert.equal(active.data.file.name,'new.pdf')
  newer.resolve(complete(newer.file)); await newSelection
  assert.equal(active.data.file.fileId,'uploaded-new.pdf')

  active=loadPage('pdf-split'); pickerFiles=[local('failed.pdf')]
  const failing=active.choose(); await tick(); uploads.at(-1).reject(new Error('network failure')); await failing
  assert.equal(active.data.file.name,'failed.pdf'); assert.equal(active.data.file.preparing,false); assert.equal(pdfSelection.blocked(active),true)
  active=loadPage('page-rotate'); pickerFiles=[local('unloaded.pdf')]
  const unloading=active.choose(); await tick(); const unloader=uploads.at(-1), departed=active
  active._pageDisposed=true; unloader.resolve(complete(unloader.file)); await unloading
  assert(!departed.data.file.fileId)
  console.log('PASS: multi-file order/deduplication, removed and replaced files, failure recovery state and unloaded-page protection')
})().catch(error=>{ console.error(error); process.exitCode=1 })

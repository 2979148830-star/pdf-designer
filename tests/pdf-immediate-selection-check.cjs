const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
let definition, picker, pendingUploads = [], records = [], submitted = [], metadataReads = []
const local = name => ({ name, path: '/tmp/' + name, type: 'pdf', size: 7669083, sizeText: '7.31MB' })
const deferred = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no }); return { promise, resolve, reject } }
const ready = file => ({ ...file, fileId: 'file-' + file.name, pageCount: 137, pages: Array.from({ length: 137 }, (_, i) => ({ number: i + 1, thumbnailUrl: '/thumb/' + (i + 1) })) })
vm.runInNewContext(fs.readFileSync('components/page-selector-workflow/index.js', 'utf8'), {
  Component(value) { definition = value },
  wx: { showToast() {}, showModal(value) { value.success({ confirm: true }) }, hideLoading() {} },
  require(name) {
    if (name.endsWith('/file')) return { choosePdfLocal: () => picker.promise, isUserCancel: error => /cancel/.test(error.message), readPdfMetadata: file => { const job = deferred(); metadataReads.push({ ...job, file }); return job.promise } }
    if (name.endsWith('/api')) return { ensureUploaded(file, progress) { const job = deferred(); pendingUploads.push({ ...job, file, progress }); return job.promise } }
    if (name.endsWith('/task')) return { submitTask: async options => { submitted.push(options) } }
    if (name.endsWith('/analytics')) return { track() {} }
    if (name.endsWith('/result-navigation')) return { openTaskDetail() {} }
    if (name.endsWith('/upload-progress')) return { update() {}, clear() {} }
    if (name.endsWith('/unprocessed')) return { add(file) { records.push(file) }, removeByFiles() {}, consumePending() { return null } }
    throw new Error(name)
  }
})
const instance = mode => ({ ...definition.methods, data: { ...definition.data, mode }, setData(value) { Object.assign(this.data, value) } })
async function start(component, file) {
  picker = deferred()
  const choosing = component.choose()
  picker.resolve([file])
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(component.data.file.name, file.name, 'selected file is visible before upload completes')
  assert.equal(component.data.preparing, true)
  return { choosing, job: pendingUploads[pendingUploads.length - 1] }
}
;(async () => {
  const component = instance('delete'), file = local('large.pdf')
  const { choosing, job } = await start(component, file)
  assert.equal(component.data.pages.length, 0, 'unknown PDF page count must not appear as one page')
  metadataReads.at(-1).resolve({ pageCount: 137, pages: Array.from({ length: 137 }, (_, index) => ({ number: index + 1 })) })
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(component.data.file.pageCount, 137, 'real page count is available without an upload result')
  assert.equal(component.data.pages.length, 137)
  assert.equal(component.data.preparing, true)
  assert.equal(component.data.pages[0].thumbnailUrl, undefined, 'numbered pages do not pretend to have thumbnails')
  component.toggle({ detail: { number: 3 } })
  job.progress({ progress: 61, stage: 'uploading' })
  assert.equal(component.data.preparationProgress, 61)
  assert.equal(component.data.preparationUploading, true)
  job.progress({ progress: 100, stage: 'registering' })
  assert.equal(component.data.preparationUploading, false, '100% upload has a distinct preparation state')
  job.progress({ progress: 100, stage: 'registering', file: ready(file) })
  await component.submit()
  assert.equal(submitted.length, 0, 'cannot submit until backend preparation finishes')
  job.resolve(ready(file)); await choosing
  assert.equal(component.data.pages.length, 137)
  assert.equal(component.data.pages[2].selected, true, 'preview updates preserve selected pages')
  assert.equal(component.data.preparing, false)
  await component.submit()
  assert.equal(submitted.length, 1)
  assert.equal(submitted[0].files[0].fileId, 'file-large.pdf', 'submission reuses the uploaded file')
  assert.equal(JSON.stringify(submitted[0].params.pages), '[3]')

  const failed = instance('extract')
  const failure = await start(failed, local('retry.pdf'))
  failure.job.reject(new Error('网络中断')); await failure.choosing
  assert.equal(failed.data.file.name, 'retry.pdf', 'failure retains selected file')
  assert.match(failed.data.prepareError, /网络中断/)
  const retry = failed.retryPreparation(), retryJob = pendingUploads[pendingUploads.length - 1]
  retryJob.resolve(ready(retryJob.file)); await retry
  assert.equal(failed.data.prepareError, '')
  assert.equal(failed.data.pages.length, 137)

  const removed = instance('delete'), removal = await start(removed, local('removed.pdf'))
  const removedMetadata = metadataReads.at(-1)
  removed.remove(); removedMetadata.resolve({ pageCount: 137, pages: ready(removal.job.file).pages }); removal.job.resolve(ready(removal.job.file)); await removal.choosing
  assert.equal(removed.data.file, null, 'late upload cannot restore a removed file')

  const replaced = instance('extract'), old = await start(replaced, local('old.pdf'))
  const oldMetadata = metadataReads.at(-1)
  const newer = await start(replaced, local('new.pdf'))
  oldMetadata.resolve({ pageCount: 137, pages: ready(old.job.file).pages })
  old.job.resolve(ready(old.job.file)); await old.choosing
  assert.equal(replaced.data.file.name, 'new.pdf', 'old request cannot overwrite a new selection')
  assert.equal(replaced.data.preparing, true)
  newer.job.resolve(ready(newer.job.file)); await newer.choosing
  assert.equal(replaced.data.file.fileId, 'file-new.pdf')

  const detached = instance('delete'), late = await start(detached, local('detached.pdf'))
  definition.lifetimes.detached.call(detached)
  const before = JSON.stringify(detached.data)
  late.job.progress({ progress: 75, stage: 'uploading' }); late.job.resolve(ready(late.job.file)); await late.choosing
  assert.equal(JSON.stringify(detached.data), before, 'disposed component ignores progress and completion')

  const picking = instance('extract'); picker = deferred(); const latePicker = picking.choose()
  definition.lifetimes.detached.call(picking); picker.resolve([local('late-picker.pdf')]); await latePicker
  assert.equal(picking.data.file, null)
  console.log('PASS: immediate file/selector display, 137-page completion, selected-page preservation, readiness guard, upload reuse, retry, removal, replacement and disposal')
})().catch(error => { console.error(error); process.exitCode = 1 })

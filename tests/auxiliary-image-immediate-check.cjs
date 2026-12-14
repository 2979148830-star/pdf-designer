const assert = require('node:assert/strict'), fs = require('node:fs'), vm = require('node:vm')
const pdfSelection = require('../utils/pdf-selection')
const tick = () => new Promise(resolve => setImmediate(resolve))
const deferred = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no }); return { promise, resolve, reject } }
let selected = [], infos = [], uploads = [], modals = 0, tasks = 0
const picture = name => ({ name, path: '/local/' + name, type: 'png', size: 120000, sizeText: '117KB' })
const uploaded = file => ({ ...file, fileId: 'ready-' + file.name, contentSecurity: { status: 'pass' } })
const wx = { getImageInfo(options) { infos.push(options) }, showToast() {}, showModal(options) { modals++; if(options.success) options.success({ confirm: true }); if(options.complete) options.complete() } }
function page(route) {
  let definition
  vm.runInNewContext(fs.readFileSync('pages/' + route + '/index.js', 'utf8'), { wx, require(name) {
    if(name.endsWith('/share')) return value => definition = value
    if(name.endsWith('/file')) return { chooseImages: async count => selected.slice(0, count) }
    if(name.endsWith('/workflow')) return { submitTask() { tasks++ } }
    if(name.endsWith('/analytics')) return { track() {} }
    if(name.endsWith('/unprocessed')) return { removeByFiles() {} }
    if(name.endsWith('/api')) return { MOCK_MODE: false, ensureUploaded(file, progress) { const job = deferred(); uploads.push({ ...job, file, progress }); return job.promise } }
    throw new Error(name)
  } })
  return { ...definition, data: JSON.parse(JSON.stringify(definition.data)), setData(data, callback) { Object.assign(this.data, data); if(callback) callback() } }
}
;(async () => {
  const signature = page('signature')
  signature.data.file = { selectionId: 'pdf-one', preparing: true, pageCount: 137, pages: [] }
  selected = [picture('one.png'), picture('two.png'), picture('three.png')]
  const firstInfo = infos.length, selecting = signature.chooseSignature(); await tick()
  assert.equal(signature.data.signatures.length, 3, 'all signature previews appear before dimension reads and PDF preparation finish')
  assert(signature.data.signatures.every(file => file.path && file.metadataPending))
  signature.updateSignature(0, { width: 240, x: 96, rotation: 20 })
  signature.removeSignature({ currentTarget: { dataset: { index: 1 } } })
  const modalCount = modals
  signature.submit(); assert.equal(modals, modalCount, 'pending images cannot be submitted')
  for(let i = 0; i < 3; i++) infos[firstInfo + i].success({ width: 1200, height: 600 })
  await selecting
  assert.equal(signature.data.signatures.length, 2, 'removed signature is not restored')
  assert.equal(signature.data.signatures[0].width, 240)
  assert.equal(signature.data.signatures[0].height, 120)
  assert.equal(signature.data.signatures[0].x, 96)
  assert.equal(signature.data.signatures[0].rotation, 20)
  assert.equal(signature.data.signaturePicking, false)
  selected = [picture('old.png')]
  const lateSignature = signature.chooseSignature(); await tick(); const pendingInfo = infos.at(-1)
  pdfSelection.show(signature, [{ type: 'pdf', name: 'new.pdf' }])
  pendingInfo.success({ width: 1200, height: 600 }); await lateSignature
  assert.equal(signature.data.signatures.length, 0, 'replacing the PDF invalidates signature metadata callbacks')
  console.log('PASS: immediate batch signature previews, edits preserved, pending submit guard, removal and PDF replacement')

  const watermark = page('watermark')
  selected = [picture('watermark.png')]
  await watermark.chooseWatermark()
  assert.equal(watermark.data.watermark.path, selected[0].path, 'watermark preview appears before getImageInfo returns')
  assert.equal(watermark.data.watermark.metadataPending, true)
  watermark.changeSize({ detail: { value: 44 } })
  infos.at(-1).success({ width: 1200, height: 600 })
  assert.equal(watermark.data.watermarkAspect, 0.5)
  assert.equal(watermark.data.size, 44)
  selected = [picture('removed.png')]; await watermark.chooseWatermark(); const removedInfo = infos.at(-1)
  watermark.removeWatermark(); removedInfo.success({ width: 300, height: 900 })
  assert.equal(watermark.data.watermark, null)
  selected = [picture('outdated.png')]; await watermark.chooseWatermark(); const olderInfo = infos.at(-1)
  selected = [picture('newest.png')]; await watermark.chooseWatermark()
  infos.at(-1).success({ width: 800, height: 400 }); olderInfo.success({ width: 400, height: 800 })
  assert.equal(watermark.data.watermark.name, 'newest.png')
  assert.equal(watermark.data.watermarkAspect, 0.5)
  console.log('PASS: immediate watermark preview, dimensions/parameters refreshed, removed and outdated callbacks ignored')

  const converter = page('image-to-pdf')
  selected = [picture('first.png'), picture('second.png'), picture('third.png')]
  const picking = converter.addImages(); await tick()
  assert.equal(converter.data.images.length, 3, 'entire image-to-PDF batch is visible before cloud upload')
  assert(converter.data.images.every(image => image.path))
  const firstJob = uploads.at(-1)
  converter.move(0, 1)
  converter.removeImage({ currentTarget: { dataset: { id: converter.data.images[2].id } } })
  converter.submit(); assert.equal(tasks, 0, 'security checks remain required before conversion')
  firstJob.resolve(uploaded(firstJob.file)); await tick()
  const secondJob = uploads.at(-1); secondJob.resolve(uploaded(secondJob.file)); await picking
  assert.equal(converter.data.images.map(image => image.name).join(','), 'second.png,first.png', 'completion preserves sorting and does not restore removed images')
  assert.equal(converter.data.safetyState, 'pass')
  const replace = page('image-to-pdf')
  selected = [picture('discarded.png')]; const discarded = replace.addImages(); await tick(); const discardedJob = uploads.at(-1)
  replace.removeImage({ currentTarget: { dataset: { id: replace.data.images[0].id } } })
  selected = [picture('replacement.png')]; const replacement = replace.addImages(); await tick(); const replacementJob = uploads.at(-1)
  discardedJob.resolve(uploaded(discardedJob.file)); await discarded
  assert.equal(replace.data.images[0].name, 'replacement.png')
  assert.equal(replace.data.checkingSafety, true, 'old completion does not unlock the new upload')
  replacementJob.resolve(uploaded(replacementJob.file)); await replacement
  assert.equal(replace.data.images[0].fileId, 'ready-replacement.png')
  const disposed = page('image-to-pdf')
  selected = [picture('unload.png')]; const late = disposed.addImages(); await tick(); const lateJob = uploads.at(-1)
  disposed._pageDisposed = true; const before = JSON.stringify(disposed.data)
  lateJob.progress({ progress: 50, stage: 'uploading' }); lateJob.resolve(uploaded(lateJob.file)); await late
  assert.equal(JSON.stringify(disposed.data), before)
  console.log('PASS: immediate image-to-PDF batch display, security guard, reordering, removal, replacement and disposal')
})().catch(error => { console.error(error); process.exitCode = 1 })

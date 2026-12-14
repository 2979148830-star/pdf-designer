// Show local files while the existing PDF preparation request runs in the background.
let sequence = 0
function currentFiles(page) {
  if (!page || page._pageDisposed || !page.data) return []
  return page.data.file ? [page.data.file] : (Array.isArray(page.data.files) ? page.data.files : [])
}
function matches(left, right) { return Boolean(left && right && left.selectionId === right.selectionId) }
function contains(page, file) { return currentFiles(page).some(item => matches(item, file)) }
function show(page, files) {
  const selected = files.map(file => Object.assign({}, file, { selectionId: 'pdf-selection-' + (++sequence), preparing: true, preparationProgress: 0, preparationStage: '正在后台上传', prepareError: '', pageCount: 0, pages: [] }))
  if (!page || page._pageDisposed || !page.data) return selected
  const previous = page.data.file
  const data = { pdfPreparing: true }
  if (Object.prototype.hasOwnProperty.call(page.data, 'file')) data.file = selected[0]
  else if (Array.isArray(page.data.files)) data.files = page.data.files.concat(selected.map(file => Object.assign({}, file, { id: file.selectionId })))
  for (const key of ['pages', 'originalPages', 'selectedPages', 'splitPoints', 'sections', 'signatures']) {
    if (Array.isArray(page.data[key])) data[key] = []
  }
  for (const key of ['totalPages', 'outputPages', 'selectedCount']) {
    if (Object.prototype.hasOwnProperty.call(page.data, key)) data[key] = 0
  }
  if ('activePage' in page.data) data.activePage = 1
  if ('previewPage' in page.data) data.previewPage = null
  if ('previewUrl' in page.data) data.previewUrl = ''
  if ('resultText' in page.data) data.resultText = ''
  if ('activeSignature' in page.data) { data.activeSignature = null; data.activeSignatureIndex = -1 }
  if ('cropStarted' in page.data) data.cropStarted = false
  page.setData(data)
  if (data.file && typeof page.onPdfSelected === 'function') page.onPdfSelected(data.file, previous)
  return selected
}
function update(page, source, changes) {
  if (!contains(page, source)) return false
  const data = {}
  if (page.data.file) data.file = Object.assign({}, page.data.file, changes)
  else data.files = page.data.files.map(file => matches(file, source) ? Object.assign({}, file, changes, { id: file.id }) : file)
  const files = data.file ? [data.file] : data.files
  data.pdfPreparing = files.some(file => file.preparing)
  page.setData(data)
  if (data.file && changes.pageCount && !data.file.prepareError && typeof page.onPdfMetadata === 'function') page.onPdfMetadata(data.file)
  return true
}
function mergePages(file, current, defaults) {
  const source = file.pages && file.pages.length ? file.pages : Array.from({ length: Number(file.pageCount) || 0 }, (_, index) => ({ number: index + 1 }))
  const metadata = new Map(source.map(item => [item.number, item]))
  const previous = new Map((current || []).map(item => [item.number, item]))
  const order = (current || []).filter(item => metadata.has(item.number)).map(item => item.number)
  source.forEach(item => { if (!previous.has(item.number)) order.push(item.number) })
  return order.map(number => {
    const old = previous.get(number)
    const page = Object.assign({}, typeof defaults === 'function' ? defaults(number) : defaults, old, metadata.get(number))
    for (const key of ['rotation', 'label', 'selected', 'splitAfter']) {
      if (old && Object.prototype.hasOwnProperty.call(old, key)) page[key] = old[key]
    }
    return page
  })
}
function blocked(page) { return currentFiles(page).some(file => file.preparing || file.prepareError) }
function staleError() { const error = new Error('文件选择已更新'); error.code = 'PDF_SELECTION_STALE'; return error }
module.exports = { show, contains, update, mergePages, blocked, staleError }

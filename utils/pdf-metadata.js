// Read the local PDF structure independently of upload and thumbnail generation.
const { countPdfPages } = require('./vendor/pdf-page-count')
const cache = new Map()
let reading = Promise.resolve()

function readBytes(path) {
  return new Promise((resolve, reject) => {
    wx.getFileSystemManager().readFile({ filePath: path, success: result => resolve(new Uint8Array(result.data)), fail: reject })
  })
}

function readPdfMetadata(file) {
  if (!file || file.type !== 'pdf' || !file.path || typeof wx.getFileSystemManager !== 'function' || file.size > 50 * 1024 * 1024) return Promise.resolve(null)
  const key = file.path + '\n' + (file.size || 0)
  if (cache.has(key)) return cache.get(key)
  // Parse one file at a time to avoid holding several large PDFs in memory.
  const result = reading.then(async () => {
    const bytes = await readBytes(file.path)
    // Give the selected-file card a frame before structural parsing starts.
    await new Promise(resolve => setTimeout(resolve, 16))
    const pageCount = await countPdfPages(bytes)
    if (!Number.isSafeInteger(pageCount) || pageCount < 1 || pageCount > 200) return null
    return { pageCount, pages: Array.from({ length: pageCount }, (_, index) => ({ number: index + 1 })), pageCountSource: 'local' }
  }).catch(() => null) // Unsupported/encrypted/corrupt files use the existing server path.
  reading = result.then(() => undefined)
  cache.set(key, result)
  if (cache.size > 8) cache.delete(cache.keys().next().value)
  result.then(metadata => { if (!metadata && cache.get(key) === result) cache.delete(key) })
  return result
}

module.exports = { readPdfMetadata }

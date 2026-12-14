// Keep cloud FileIDs in settings; temporary URLs belong only to the current session.
const cache = new Map()
const pending = new Map()
const failures = new Map()
const CACHE_MS = 5 * 60 * 1000

function supported() {
  return typeof wx !== 'undefined' && wx.cloud &&
    (typeof wx.cloud.callFunction === 'function' || typeof wx.cloud.getTempFileURL === 'function')
}
function request(batch) {
  // The server signs only the theme whitelist, including administrator uploads.
  if (typeof wx.cloud.callFunction === 'function') {
    return wx.cloud.callFunction({ name: 'themeAssets', data: { fileList: batch } })
      .then(response => {
        if (!response.result || response.result.code !== 'SUCCESS') throw new Error('THEME_SERVICE_FAILED')
        return response.result
      })
  }
  return wx.cloud.getTempFileURL({ fileList: batch })
}
function source(fileID) {
  if (!fileID || !fileID.startsWith('cloud://') || !supported()) return fileID || ''
  const saved = cache.get(fileID)
  return saved && saved.expires > Date.now() ? saved.url : ''
}
function failed(fileID) { return failures.has(fileID) }
function previewSource(fileID) {
  if (!fileID || !fileID.startsWith('cloud://')) return fileID || ''
  const filename = fileID.split('/').pop()
  return '/assets/theme-previews/' + filename.replace(/\.png$/, '.jpg')
}
function markFailed(fileID) {
  if (!fileID) return
  cache.delete(fileID)
  failures.set(fileID, 'IMAGE_LOAD_FAILED')
}
function load(fileIDs) {
  const ids = Array.from(new Set(fileIDs.filter(Boolean)))
  if (!supported()) return Promise.resolve()
  const missing = ids.filter(id => id.startsWith('cloud://') && !source(id) && !pending.has(id))
  for (let offset = 0; offset < missing.length; offset += 50) {
    const batch = missing.slice(offset, offset + 50)
    const task = Promise.resolve().then(() => request(batch))
      .then(result => {
        const files = result.fileList || []
        batch.forEach(id => {
          const file = files.find(item => item.fileID === id)
          const url = file && (file.tempFileURL || file.tempFileUrl)
          if (file && Number(file.status) === 0 && /^https:\/\//.test(url || '')) {
            cache.set(id, { url, expires: Date.now() + CACHE_MS })
            failures.delete(id)
          } else {
            failures.set(id, file && file.errMsg || 'NO_TEMP_URL')
            console.warn('[theme-image]', id, file && file.errMsg || 'NO_TEMP_URL')
          }
        })
      }).catch(error => {
        batch.forEach(id => failures.set(id, 'CLOUD_REQUEST_FAILED'))
        console.warn('[theme-image] cloud request failed', error.errCode || error.code || '')
      }).then(() => { batch.forEach(id => pending.delete(id)) })
    batch.forEach(id => pending.set(id, task))
  }
  return Promise.all(ids.map(id => pending.get(id)).filter(Boolean)).then(() => undefined)
}

module.exports = { source, previewSource, failed, markFailed, load }

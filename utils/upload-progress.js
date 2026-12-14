function getGlobalData() {
  if (typeof getApp !== 'function') return null
  const app = getApp()
  if (!app) return null
  app.globalData = app.globalData || {}
  return app.globalData
}

const jobs = new Map()

function publish() {
  const globalData = getGlobalData()
  if (!globalData) return
  const values = Array.from(jobs.values())
  globalData.uploadProgress = values.length ? values[values.length - 1] : null
}

function begin(stage, options) {
  const id = 'upload-' + Date.now() + '-' + Math.random().toString(36).slice(2, 10)
  update(0, stage, id)
  if (options) { Object.assign(jobs.get(id), options); publish() }
  return id
}

function update(progress, stage, id) {
  jobs.set(id || 'legacy', Object.assign({}, jobs.get(id || 'legacy'), {
    active: true,
    progress: Math.max(0, Math.min(100, Number(progress) || 0)),
    stage: stage || '正在上传文件'
  }))
  publish()
}

function clear(id) {
  jobs.delete(id || 'legacy')
  publish()
}

function currentForPage() {
  const globalData = getGlobalData()
  const current = globalData && globalData.uploadProgress
  if (!current || !current.active) return null
  if (typeof getCurrentPages !== 'function') return current
  const pages = getCurrentPages()
  const page = pages && pages[pages.length - 1]
  if (current.scope && (!page || page.route !== current.scope)) return null
  if (current.phase === 'selection') {
    const files = page && page.data && (page.data.file ? [page.data.file] : page.data.files)
    if (!Array.isArray(files) || !files.some(file => file.preparing)) return null
  }
  return current
}

module.exports = { begin, update, clear, currentForPage }

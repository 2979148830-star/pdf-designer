const STORAGE_KEY = 'pdf-toolbox-unprocessed-files'
const MAX_AGE = 24 * 60 * 60 * 1000

function globalData() {
  if (typeof getApp !== 'function') return null
  const app = getApp()
  if (!app) return null
  app.globalData = app.globalData || {}
  return app.globalData
}

function currentRoute() {
  try {
    const pages = getCurrentPages()
    const page = pages && pages[pages.length - 1]
    return page && page.route ? '/' + page.route : ''
  } catch (error) {
    return ''
  }
}

function read() {
  const value = wx.getStorageSync(STORAGE_KEY)
  const items = Array.isArray(value) ? value : []
  const now = Date.now()
  const active = items.filter(item => item && (!item.createdAt || now - Number(item.createdAt) < MAX_AGE))
  if (active.length !== items.length) wx.setStorageSync(STORAGE_KEY, active)
  return active
}

function write(items) { wx.setStorageSync(STORAGE_KEY, items.slice(0, 50)) }

function fileKeys(file) {
  if (!file) return []
  return [file.fileId, file.path, file.tempFilePath].filter(Boolean).map(value => String(value))
}

function fileKey(file) { return fileKeys(file)[0] || '' }

function sameFile(left, right) {
  const leftKeys = fileKeys(left)
  return fileKeys(right).some(key => leftKeys.indexOf(key) > -1)
}

function cloneFile(file) {
  if (!file) return null
  return Object.assign({}, file, { pages: Array.isArray(file.pages) ? file.pages.map(page => Object.assign({}, page)) : file.pages })
}

function add(file, meta) {
  if (!file) return null
  const config = meta || {}
  const items = read()
  const existingIndex = items.findIndex(item => sameFile(item.file, file))
  const now = Date.now()
  const existing = existingIndex > -1 ? items[existingIndex] : null
  const record = Object.assign({}, existing || {}, {
    id: existing && existing.id ? existing.id : 'unprocessed-' + now + '-' + Math.random().toString(36).slice(2, 8),
    status: 'unprocessed',
    statusText: '未处理',
    toolKey: config.toolKey || (existing && existing.toolKey) || '',
    toolName: config.toolName || (existing && existing.toolName) || 'PDF文件',
    resumeRoute: config.resumeRoute || (existing && existing.resumeRoute) || currentRoute(),
    resumeState: config.resumeState || (existing && existing.resumeState) || null,
    file: cloneFile(file),
    sourceFileName: file.name || '未命名文件',
    sourceName: file.name || '未命名文件',
    fileType: file.type || '',
    fileSize: Number(file.size) || 0,
    sizeText: file.sizeText || '',
    createdAt: existing && existing.createdAt ? existing.createdAt : now,
    createdTime: existing && existing.createdTime ? existing.createdTime : new Date(now).toLocaleString('zh-CN', { hour12: false })
  })
  if (existingIndex > -1) items.splice(existingIndex, 1)
  items.unshift(record)
  write(items)
  return record
}

function list() { return read() }
function get(id) { return read().find(item => String(item.id) === String(id)) || null }
function remove(id) { write(read().filter(item => String(item.id) !== String(id))) }

function removeByFiles(files) {
  const values = (files || []).filter(Boolean)
  if (!values.length) return
  write(read().filter(item => !values.some(file => sameFile(item.file, file))))
}

function setPending(id) {
  const data = globalData()
  const record = get(id)
  if (data) data.pendingUnprocessed = record
  return record
}

function pendingForCurrentRoute() {
  const data = globalData()
  const record = data && data.pendingUnprocessed
  if (!record) return null
  const route = currentRoute()
  if (record.resumeRoute && route && record.resumeRoute.split('?')[0] !== route) return null
  return record
}

function consumePending() {
  const data = globalData()
  const record = pendingForCurrentRoute()
  if (record && data) data.pendingUnprocessed = null
  return record
}

function clearPending() {
  const data = globalData()
  if (data) data.pendingUnprocessed = null
}

module.exports = { add, list, get, remove, removeByFiles, setPending, pendingForCurrentRoute, consumePending, clearPending, currentRoute }

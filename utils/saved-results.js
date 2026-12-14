// Only index files explicitly cached by the user; never delete user files on a timer.
const KEY = 'pdf-toolbox-saved-results-v1'
const pending = new Map()
function exists(path) {
  try { wx.getFileSystemManager().accessSync(path); return true } catch (error) { return false }
}
function list() {
  const source = wx.getStorageSync(KEY)
  const files = (Array.isArray(source) ? source : []).filter(file => file.tempFilePath && exists(file.tempFilePath))
  if (Array.isArray(source) && files.length !== source.length) wx.setStorageSync(KEY, files)
  return files
}
function taskFiles(taskId) { return list().filter(file => file.taskId === taskId) }
function find(taskId, index) { return taskFiles(taskId).find(file => Number(file.index) === Number(index)) }
async function saveOnce(taskId, file, downloaded) {
  const cached = find(taskId, file.index)
  if (cached) return cached
  const saved = await new Promise((resolve, reject) => wx.saveFile({ tempFilePath: downloaded.tempFilePath, success: resolve, fail: reject }))
  const files = list()
  const record = Object.assign({}, file, { taskId, tempFilePath: saved.savedFilePath, cachedAt: Date.now() })
  // A failed storage write must not report that the cache can be found later.
  wx.setStorageSync(KEY, files.concat(record))
  return record
}
function save(taskId, file, downloaded) {
  const key = JSON.stringify([taskId, Number(file.index)])
  if (pending.has(key)) return pending.get(key)
  const work = saveOnce(taskId, file, downloaded).finally(() => pending.delete(key))
  pending.set(key, work)
  return work
}
async function removeTask(taskId) {
  const targets = taskFiles(taskId)
  const removed = new Set()
  let failed = 0
  for (const file of targets) {
    try {
      await new Promise((resolve, reject) => wx.removeSavedFile({ filePath: file.tempFilePath, success: resolve, fail: reject }))
      removed.add(file.tempFilePath)
    } catch (error) {
      if (exists(file.tempFilePath)) failed += 1
      else removed.add(file.tempFilePath)
    }
  }
  wx.setStorageSync(KEY, list().filter(file => !removed.has(file.tempFilePath)))
  return { removed: removed.size, failed }
}
function tasks() {
  const groups = new Map()
  list().forEach(file => {
    const value = groups.get(file.taskId) || { taskId: file.taskId, name: file.name, count: 0, cachedAt: file.cachedAt }
    value.count += 1
    groups.set(file.taskId, value)
  })
  return Array.from(groups.values()).sort((a, b) => b.cachedAt - a.cachedAt)
}
module.exports = { list, find, save, tasks, taskFiles, removeTask }

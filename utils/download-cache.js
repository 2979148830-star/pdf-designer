// Only this module owns files under result-cache; saved/exported files are separate.
const entries = new Map()
const pending = new Map()
const TTL = 24 * 60 * 60 * 1000
const MAX_FILES = 20
const MAX_BYTES = 100 * 1024 * 1024
let initialized = null

function fsCall(method, options) {
  return new Promise((resolve, reject) => wx.getFileSystemManager()[method](Object.assign({}, options, { success: resolve, fail: reject })))
}

function cacheDir() { return wx.env.USER_DATA_PATH + '/result-cache' }

async function cleanup(keepPath) {
  const result = await fsCall('readdir', { dirPath: cacheDir() })
  const files = []
  for (const name of result.files || []) {
    if (!/^result-\d+-[a-z0-9]+\./.test(name)) continue
    const path = cacheDir() + '/' + name
    try {
      const result = await fsCall('stat', { path })
      files.push({ path, size: Number(result.stats.size) || 0, time: Number(name.split('-')[1]) })
    } catch (error) {}
  }
  files.sort((a, b) => a.path === keepPath ? -1 : b.path === keepPath ? 1 : b.time - a.time)
  let count = 0
  let bytes = 0
  for (const file of files) {
    count += 1
    bytes += file.size
    if (file.path !== keepPath && (Date.now() - file.time > TTL || count > MAX_FILES || bytes > MAX_BYTES)) {
      try { await fsCall('unlink', { filePath: file.path }) } catch (error) {}
    }
  }
}

async function initialize() {
  if (!initialized) initialized = (async () => {
    try { await fsCall('mkdir', { dirPath: cacheDir(), recursive: true }) } catch (error) {
      // An existing directory is usable; other errors surface when writing.
      await fsCall('access', { path: cacheDir() })
    }
    await cleanup()
  })().catch(error => { initialized = null; throw error })
  return initialized
}

async function write(data, name) {
  await initialize()
  const extension = String(name || '').split('.').pop().toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 10) || 'bin'
  const path = cacheDir() + '/result-' + Date.now() + '-' + Math.random().toString(36).slice(2, 12) + '.' + extension
  await fsCall('writeFile', { filePath: path, data })
  await cleanup(path).catch(() => {})
  return path
}

async function getOrDownload(key, loader) {
  const cached = entries.get(key)
  if (cached && Date.now() - cached.time < TTL) {
    try {
      await fsCall('access', { path: cached.path })
      return cached.path
    } catch (error) { entries.delete(key) }
  }
  if (pending.has(key)) return pending.get(key)
  const request = (async () => {
    const path = await loader()
    entries.set(key, { path, time: Date.now() })
    if (entries.size > 100) entries.delete(entries.keys().next().value)
    return path
  })()
  pending.set(key, request)
  try { return await request } finally { pending.delete(key) }
}

module.exports = { write, getOrDownload }

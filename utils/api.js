const APP_CONFIG = require('../config/app')
const { getInstallationId } = require('./identity')
const downloadCache = require('./download-cache')

const BASE_URL = String(APP_CONFIG.API_BASE_URL || '').replace(/\/$/, '')
const MOCK_MODE = APP_CONFIG.MOCK_MODE
const CLOUD_MODE = Boolean(APP_CONFIG.CLOUD_MODE)
const CLOUD_ENV_ID = String(APP_CONFIG.CLOUD_ENV_ID || '')
const CLOUD_SERVICE = String(APP_CONFIG.CLOUD_SERVICE || '')
const TOKEN_KEY = 'pdf-toolbox-session-token'
const CLOUD_TIMEOUT = 15000
const CLOUD_RETRY_DELAYS = [700, 1600]
let sessionPromise = null
let healthSnapshot = null
let healthPromise = null

function wait(ms) {
  return new Promise(resolve => setTimeout(resolve, ms))
}

function parsePayload(value) {
  if (typeof value !== 'string') return value
  try { return JSON.parse(value) } catch (error) { return null }
}

function publicErrorMessage(code, message) {
  if (code === 'CONTENT_SECURITY_REJECTED') return '内容含违规信息，请修改或更换后重试'
  if (/^CONTENT_SECURITY_/.test(code) && !['CONTENT_SECURITY_TEXT_TOO_LONG', 'CONTENT_SECURITY_IMAGE_TOO_LARGE'].includes(code)) return '暂时无法处理，请稍后重试'
  if (/errcode|errmsg|trace[_-]?id|msgSecCheck|imgSecCheck|mediaCheckAsync|suggest\s*[:=]|label\s*[:=]/i.test(String(message || ''))) return '暂时无法处理，请稍后重试'
  return message
}

function unwrapResponse(response) {
  const payload = parsePayload(response.data)
  if (response.statusCode < 200 || response.statusCode >= 300 || !payload || payload.success === false) {
    const detail = payload && payload.error ? payload.error : {}
    const error = new Error(publicErrorMessage(detail.code || '', detail.message) || '服务请求失败（' + response.statusCode + '）')
    error.code = detail.code || 'HTTP_' + response.statusCode
    error.statusCode = response.statusCode
    throw error
  }
  return payload && payload.success === true ? payload.data : payload
}

function normalizeCloudError(value) {
  const raw = String((value && (value.errMsg || value.message)) || value || '')
  const timeout = String(value && value.errCode || '') === '102002' || /102002|timeout|超时/i.test(raw)
  const error = new Error(timeout ? '服务正在启动，请稍后重试' : '服务连接失败，请检查网络后重试')
  error.code = timeout ? 'CLOUD_TIMEOUT' : 'CLOUD_UNAVAILABLE'
  error.cause = value
  return error
}

function isRetryableCloudError(error) {
  const message = String((error && (error.errMsg || error.message)) || error || '')
  return String(error && error.errCode || '') === '102002' || /102002|timeout|超时|network|socket|fail/i.test(message)
}

function callCloudContainer(options, attempt) {
  const currentAttempt = Number(attempt) || 0
  return new Promise((resolve, reject) => {
    wx.cloud.callContainer({
      config: { env: CLOUD_ENV_ID },
      path: options.path,
      method: options.method || 'GET',
      data: options.data,
      header: Object.assign({}, options.header || {}, { 'X-WX-SERVICE': CLOUD_SERVICE }),
      responseType: options.responseType,
      timeout: Math.min(CLOUD_TIMEOUT, options.timeout || CLOUD_TIMEOUT),
      success: resolve,
      fail(error) {
        if (currentAttempt < CLOUD_RETRY_DELAYS.length && isRetryableCloudError(error)) {
          wait(CLOUD_RETRY_DELAYS[currentAttempt]).then(() => callCloudContainer(options, currentAttempt + 1)).then(resolve, reject)
          return
        }
        reject(normalizeCloudError(error))
      }
    })
  })
}

function rawRequest(options) {
  if (CLOUD_MODE) {
    if (!CLOUD_ENV_ID || !CLOUD_SERVICE) return Promise.reject(new Error('尚未配置云托管环境或服务名称'))
    return callCloudContainer(options, 0)
  }
  return new Promise((resolve, reject) => {
    wx.request(Object.assign({ timeout: APP_CONFIG.REQUEST_TIMEOUT || 30000 }, options, { success: resolve, fail: reject }))
  })
}

function loginCode() {
  return new Promise(resolve => {
    wx.login({ success: result => resolve(result.code || ''), fail: () => resolve('') })
  })
}

async function ensureSession(force) {
  if (MOCK_MODE) return ''
  if (!CLOUD_MODE && !BASE_URL) throw new Error('尚未配置 API_BASE_URL')
  if (!force) {
    const stored = wx.getStorageSync(TOKEN_KEY)
    if (stored) return stored
  }
  if (sessionPromise) return sessionPromise
  sessionPromise = (async () => {
    const code = await loginCode()
    const response = await rawRequest({
      path: '/auth/session',
      url: BASE_URL + '/auth/session',
      method: 'POST',
      data: { code, installationId: getInstallationId() },
      header: { 'content-type': 'application/json' }
    })
    const data = unwrapResponse(response)
    wx.setStorageSync(TOKEN_KEY, data.token)
    return data.token
  })()
  try { return await sessionPromise } finally { sessionPromise = null }
}

async function request(options, retry) {
  const token = await ensureSession(false)
  const response = await rawRequest(Object.assign({}, options, {
    path: options.path,
    url: BASE_URL + options.path,
    header: Object.assign({}, options.header || {}, token ? { Authorization: 'Bearer ' + token } : {})
  }))
  if (response.statusCode === 401 && retry !== false) {
    wx.removeStorageSync(TOKEN_KEY)
    await ensureSession(true)
    return request(options, false)
  }
  const payload = parsePayload(response.data)
  if (response.statusCode === 503 && payload && payload.error && payload.error.code === 'FILE_REGISTRATION_PENDING' && retry !== false) {
    await wait(900)
    return request(options, false)
  }
  return unwrapResponse(response)
}

async function warmup(force) {
  if (MOCK_MODE) return { status: 'skipped' }
  if (!force && healthSnapshot && Date.now() - healthSnapshot.checkedAt < 30000) return healthSnapshot.data
  if (!healthPromise) healthPromise = (async () => {
    const response = await rawRequest({ path: '/health', url: BASE_URL + '/health', method: 'GET', timeout: CLOUD_TIMEOUT })
    const data = unwrapResponse(response)
    healthSnapshot = { data, checkedAt: Date.now() }
    return data
  })()
  try { return await healthPromise } finally { healthPromise = null }
}

async function ensureToolAvailable(toolKey, params) {
  const imageTool = require('./image-tools').IMAGE_TOOLS.some(tool => tool.key === toolKey)
  const ocrTool = ['ocr-pdf', 'searchable-pdf', 'image-ocr'].includes(toolKey)
  const officeTool = ['word-to-pdf', 'excel-to-pdf', 'ppt-to-pdf'].includes(toolKey)
  if (MOCK_MODE || (!imageTool && !ocrTool && !officeTool)) return
  const language = String(params && params.language || 'mixed')
  const required = language === 'en' ? ['eng'] : language === 'zh' ? ['chi_sim'] : ['eng', 'chi_sim']
  const unavailable = health => !health ||
    (['image-cutout', 'image-id-photo'].includes(toolKey) && !health.imageCutoutModelReady) ||
    (toolKey === 'image-restore' && params && params.colorize && !health.imageColorizationModelReady) ||
    (health.capabilityVersion === 1 && health.capabilities && ((officeTool && !health.capabilities.office[toolKey]) ||
      (ocrTool && !required.every(value => (health.capabilities.ocrLanguages || []).includes(value)))))
  let health = await warmup()
  for (let attempt = 0; attempt < 8 && health && health.capabilities && health.capabilities.status === 'checking' && unavailable(health); attempt += 1) {
    await wait(600)
    health = await warmup(true)
  }
  if (imageTool && (!health || !(Number(health.imageToolCount) >= 20) ||
      (['image-cutout', 'image-id-photo'].includes(toolKey) && !health.imageCutoutModelReady) ||
      (toolKey === 'image-restore' && params && params.colorize && !health.imageColorizationModelReady))) {
    throw new Error('图片处理服务尚未就绪，请稍后再试')
  }
  if (health && health.capabilityVersion === 1 && health.capabilities) {
    const runtime = health.capabilities
    if (runtime.status === 'checking' && unavailable(health)) throw new Error('服务正在准备，请稍后再试')
    if (officeTool && !runtime.office[toolKey]) throw new Error('办公文件转换服务尚未就绪，请稍后再试')
    if (ocrTool && !required.every(value => (runtime.ocrLanguages || []).includes(value))) throw new Error('所选语言的文字识别服务尚未就绪，请稍后再试')
  }
}

function notifyUploadProgress(callback, detail) {
  if (typeof callback !== 'function') return
  try { callback(detail || {}) } catch (error) {}
}

function isTransientRegistrationError(error) {
  const code = String(error && error.code || '')
  const message = String((error && error.message) || error || '')
  return code === 'CLOUD_TIMEOUT' || code === 'CLOUD_UNAVAILABLE' || code === 'FILE_REGISTRATION_PENDING' || code === 'HTTP_503' ||
    Number(error && error.statusCode) === 503 || /超时|timeout|网络|network|socket|正在读取/i.test(message)
}

async function waitForFileReady(fileId, onProgress) {
  const path = '/files/' + encodeURIComponent(fileId)
  let transientErrors = 0
  for (let attempt = 0; attempt < 90; attempt += 1) {
    if (attempt > 0) await wait(Math.min(3000, 700 + attempt * 120))
    try {
      const file = await request({ path, method: 'GET', timeout: CLOUD_TIMEOUT })
      const status = String(file && file.registrationStatus || 'ready')
      if (status === 'ready' || file.ready === true) {
        notifyUploadProgress(onProgress, { progress: 100, stage: 'ready', file })
        return file
      }
      if (status === 'failed') {
        const error = new Error(publicErrorMessage(file.errorCode || '', file.errorMessage) || '文件预处理失败，请更换文件后重试')
        error.code = file.errorCode || 'FILE_REGISTRATION_FAILED'
        error.registrationComplete = true
        throw error
      }
      notifyUploadProgress(onProgress, { progress: 100, stage: 'registering', file })
      transientErrors = 0
    } catch (error) {
      const code = String(error && error.code || '')
      if (code && !['CLOUD_TIMEOUT', 'CLOUD_UNAVAILABLE', 'HTTP_503', 'FILE_REGISTRATION_PENDING'].includes(code)) throw error
      transientErrors += 1
      if (transientErrors >= 5) throw error
    }
  }
  const error = new Error('文件预处理超时，请稍后到文件页重试')
  error.code = 'FILE_REGISTRATION_TIMEOUT'
  throw error
}

async function uploadFile(file, retry, onProgress) {
  if (file && file.fileId) return file
  if (MOCK_MODE) {
    await wait(260)
    notifyUploadProgress(onProgress, { progress: 100, stage: 'ready' })
    return { fileId: 'mock-file-' + Date.now(), name: file.name, pageCount: file.pageCount || 12, pages: file.pages || [] }
  }
  if (CLOUD_MODE) {
    await ensureSession(false)
    const extension = String(file.type || (file.name || '').split('.').pop() || 'bin').toLowerCase()
    const safeOwner = getInstallationId().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80)
    const cloudPath = 'uploads/' + safeOwner + '/' + Date.now() + '-' + Math.random().toString(36).slice(2, 10) + '.' + extension
    const progressCallback = onProgress || (file && file.onUploadProgress)
    notifyUploadProgress(progressCallback, { progress: 0, stage: 'uploading' })
    const uploaded = await new Promise((resolve, reject) => {
      const task = wx.cloud.uploadFile({ cloudPath, filePath: file.path, success: resolve, fail: reject })
      if (task && task.onProgressUpdate) task.onProgressUpdate(info => notifyUploadProgress(progressCallback, {
        progress: Number(info.progress) || 0,
        loaded: Number(info.totalBytesSent) || 0,
        total: Number(info.totalBytesExpectedToSend) || Number(file.size) || 0,
        stage: 'uploading'
      }))
    })
    const cloudFileId = uploaded.fileID
    notifyUploadProgress(progressCallback, { progress: 100, stage: 'registering' })
    const tempResult = await wx.cloud.getTempFileURL({ fileList: [cloudFileId] })
    const first = tempResult.fileList && tempResult.fileList[0]
    const tempUrl = first && (first.tempFileURL || first.tempFileUrl)
    if (!cloudFileId || !tempUrl) throw new Error('未能获取云存储临时地址')
    const registerOptions = {
      path: '/files/register',
      method: 'POST',
      data: { cloudFileId, tempUrl, name: file.name, type: file.type, size: file.size },
      header: { 'content-type': 'application/json' },
      timeout: CLOUD_TIMEOUT
    }
    let registered = null
    let registrationComplete = false
    try {
      let lastError = null
      for (let attempt = 0; attempt < 8; attempt += 1) {
        try {
          registered = await request(registerOptions)
          break
        } catch (error) {
          lastError = error
          if (!isTransientRegistrationError(error) || attempt === 7) throw error
          await wait(Math.min(3000, 700 + attempt * 500))
        }
      }
      if (!registered || !registered.fileId) throw lastError || new Error('文件注册失败，请重试')
      const ready = await waitForFileReady(registered.fileId, progressCallback)
      registrationComplete = true
      return ready
    } catch (error) {
      registrationComplete = Boolean(error.registrationComplete)
      throw error
    } finally {
      if (registrationComplete) {
        try { await wx.cloud.deleteFile({ fileList: [cloudFileId] }) } catch (error) {}
      }
    }
  }
  const token = await ensureSession(false)
  const progressCallback = onProgress || (file && file.onUploadProgress)
  notifyUploadProgress(progressCallback, { progress: 0, stage: 'uploading' })
  const response = await new Promise((resolve, reject) => {
    const task = wx.uploadFile({
      url: BASE_URL + '/files',
      filePath: file.path,
      name: 'file',
      header: token ? { Authorization: 'Bearer ' + token } : {},
      timeout: 120000,
      success: resolve,
      fail: reject
    })
    if (task && task.onProgressUpdate) task.onProgressUpdate(info => notifyUploadProgress(progressCallback, {
      progress: Number(info.progress) || 0,
      loaded: Number(info.totalBytesSent) || 0,
      total: Number(info.totalBytesExpectedToSend) || Number(file.size) || 0,
      stage: 'uploading'
    }))
  })
  if (response.statusCode === 401 && retry !== false) {
    wx.removeStorageSync(TOKEN_KEY)
    await ensureSession(true)
    return uploadFile(file, false, onProgress)
  }
  notifyUploadProgress(progressCallback, { progress: 100, stage: 'ready' })
  return unwrapResponse(response)
}

async function ensureUploaded(file, onProgress) {
  if (!file || file.fileId) return file
  const uploaded = await uploadFile(file, true, onProgress)
  return Object.assign({}, file, uploaded)
}

async function createTask(payload) {
  if (MOCK_MODE) {
    await wait(360)
    const id = payload.clientTaskId || ('task-' + Date.now() + '-' + Math.floor(Math.random() * 1000))
    return { id, taskId: id, status: 'processing', progress: 30 }
  }
  return request({ path: '/tasks', method: 'POST', data: payload, header: { 'content-type': 'application/json' }, timeout: 60000 })
}

async function getTaskStatus(taskId) {
  if (MOCK_MODE) {
    await wait(1000)
    return { id: taskId, taskId, status: 'success', progress: 100 }
  }
  return request({ path: '/tasks/' + taskId, method: 'GET' })
}

async function getTaskList() {
  if (MOCK_MODE) return []
  return request({ path: '/tasks', method: 'GET' })
}

async function deleteTask(taskId) {
  if (MOCK_MODE) return { deleted: true }
  return request({ path: '/tasks/' + taskId, method: 'DELETE' })
}

async function downloadResult(taskId) {
  if (MOCK_MODE) {
    await wait(180)
    return { taskId, mock: true, message: 'Mock 模式不生成真实文件' }
  }
  return request({ path: '/tasks/' + taskId + '/download', method: 'GET' })
}

async function downloadToTemp(info) {
  const key = getInstallationId() + ':' + (info.path || info.cloudFileId || info.url) + ':' + (info.name || '')
  const tempFilePath = await downloadCache.getOrDownload(key, async () => (await downloadUncached(info)).tempFilePath)
  return Object.assign({}, info, { tempFilePath })
}

async function downloadUncached(info, retry) {
  if (CLOUD_MODE) {
    if (info.cloudFileId) {
      try {
        const downloaded = await new Promise((resolve, reject) => wx.cloud.downloadFile({ fileID: info.cloudFileId, success: resolve, fail: reject }))
        if (downloaded && downloaded.tempFilePath) return Object.assign({}, info, { tempFilePath: downloaded.tempFilePath })
      } catch (error) {
        // Storage security rules may reject server-generated objects. The
        // authenticated container download below remains the safe fallback.
      }
    }
    const token = await ensureSession(false)
    const response = await callCloudContainer({
      path: info.path,
      method: 'GET',
      header: token ? { Authorization: 'Bearer ' + token } : {},
      responseType: 'arraybuffer',
      timeout: CLOUD_TIMEOUT
    }, 0)
    if (response.statusCode === 401 && retry !== false) {
      wx.removeStorageSync(TOKEN_KEY)
      await ensureSession(true)
      return downloadUncached(info, false)
    }
    if (response.statusCode < 200 || response.statusCode >= 300) { const error = new Error('文件下载失败（' + response.statusCode + '）'); error.statusCode = response.statusCode; throw error }
    const tempFilePath = await downloadCache.write(response.data, info.name)
    return Object.assign({}, info, { tempFilePath })
  }
  const token = await ensureSession(false)
  const response = await new Promise((resolve, reject) => {
    wx.downloadFile({
      url: info.url,
      header: token ? { Authorization: 'Bearer ' + token } : {},
      timeout: 120000,
      success: resolve,
      fail: reject
    })
  })
  if (response.statusCode === 401 && retry !== false) {
    wx.removeStorageSync(TOKEN_KEY)
    await ensureSession(true)
    return downloadUncached(info, false)
  }
  if (response.statusCode < 200 || response.statusCode >= 300) { const error = new Error('文件下载失败（' + response.statusCode + '）'); error.statusCode = response.statusCode; throw error }
  return Object.assign({}, info, { tempFilePath: response.tempFilePath })
}

async function reportAnalytics(event) {
  if (!APP_CONFIG.ENABLE_ANALYTICS || MOCK_MODE || (!CLOUD_MODE && !BASE_URL)) return { accepted: true, mock: true }
  return request({ path: '/analytics/events', method: 'POST', data: event, header: { 'content-type': 'application/json' } })
}

function getContentSecurityStatus() {
  return request({ path: '/security/status', method: 'GET' })
}

async function submitFeedback(payload) {
  if (MOCK_MODE || (!CLOUD_MODE && !BASE_URL)) return { feedbackId: payload && payload.feedbackId, mock: true }
  return request({ path: '/feedback', method: 'POST', data: payload || {}, header: { 'content-type': 'application/json' } })
}

module.exports = {
  BASE_URL, MOCK_MODE, CLOUD_MODE, warmup, ensureToolAvailable, ensureSession, uploadFile, ensureUploaded, waitForFileReady, createTask, getTaskStatus,
  getTaskList, deleteTask, downloadResult, downloadToTemp, reportAnalytics, getContentSecurityStatus, submitFeedback
}

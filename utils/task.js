const api = require('./api')
const analytics = require('./analytics')
const { getInstallationId, restoreInstallationId } = require('./identity')
const unprocessed = require('./unprocessed')

const STORAGE_KEY = 'pdf-toolbox-tasks'
const MOCK_DURATION = 1400

function getTasks() {
  const tasks = wx.getStorageSync(STORAGE_KEY) || []
  const now = Date.now()
  let changed = false
  tasks.forEach(item => {
    if (api.MOCK_MODE && item.status === 'processing' && now - item.startedAt >= MOCK_DURATION) {
      item.status = 'success'
      item.statusText = '已完成'
      item.progress = 100
      item.completedAt = item.startedAt + MOCK_DURATION
      item.duration = item.completedAt - item.startedAt
      changed = true
    }
  })
  if (changed) wx.setStorageSync(STORAGE_KEY, tasks)
  return tasks
}

function saveTasks(tasks) {
  wx.setStorageSync(STORAGE_KEY, tasks)
}

function formatTime(date) {
  const pad = value => String(value).padStart(2, '0')
  return [date.getFullYear(), pad(date.getMonth() + 1), pad(date.getDate())].join('-') + ' ' + pad(date.getHours()) + ':' + pad(date.getMinutes())
}

function createLocalTaskId(now) {
  return 'local-' + now + '-' + Math.random().toString(36).slice(2, 12)
}

function statusText(status) {
  return status === 'success' ? '已完成' : status === 'failed' ? '失败' : status === 'pending' ? '等待处理' : '处理中'
}

async function prepareFiles(sourceFiles, onUploadProgress, onFileReady) {
  const uploaded = []
  for (let index = 0; index < sourceFiles.length; index += 1) {
    const file = await api.ensureUploaded(sourceFiles[index], detail => {
      if (typeof onUploadProgress === 'function') onUploadProgress(Object.assign({}, detail, { index, count: sourceFiles.length, file: sourceFiles[index] }))
    })
    if (typeof onFileReady === 'function') onFileReady(file, index)
    uploaded.push(file)
  }
  return uploaded
}

async function submitTask(options) {
  const config = options || {}
  const sourceFiles = config.files || []
  if (!sourceFiles.length) throw new Error('请先选择文件')
  const mainFile = sourceFiles[0]
  const now = Date.now()
  const initialTasks = getTasks()
  const installationId = restoreInstallationId(initialTasks.length ? initialTasks[0].installationId : getInstallationId())
  const localId = createLocalTaskId(now)
  const sourceName = sourceFiles.length > 1 ? mainFile.name + ' 等' + sourceFiles.length + '个文件' : mainFile.name
  const pendingItem = {
    id: localId,
    taskId: localId,
    toolType: config.toolKey,
    toolKey: config.toolKey,
    toolName: config.toolName,
    sourceFileName: sourceName,
    sourceName,
    fileType: mainFile.type || '',
    fileSize: sourceFiles.reduce((total, file) => total + (file.size || 0), 0),
    sizeText: mainFile.sizeText || '0B',
    outputSize: 0,
    status: 'pending',
    statusText: '等待处理',
    createdAt: now,
    createdTime: formatTime(new Date(now)),
    startedAt: 0,
    completedAt: 0,
    duration: 0,
    errorCode: '',
    errorMessage: '',
    userId: installationId,
    installationId,
    progress: 5
  }
  initialTasks.unshift(pendingItem)
  saveTasks(initialTasks.slice(0, 50))
  analytics.track('task_submit', { toolType: config.toolKey, taskId: localId, fileType: pendingItem.fileType, fileSize: pendingItem.fileSize, status: 'pending' })

  let response
  try {
    const uploadedFiles = await prepareFiles(sourceFiles, config.onUploadProgress, (file, index) => {
      unprocessed.add(file, { toolKey: config.toolKey, toolName: config.toolName, resumeRoute: config.resumeRoute })
      if (typeof config.onFileReady === 'function') config.onFileReady(file, index)
    })
    response = await api.createTask({
      clientTaskId: localId,
      toolType: config.toolKey,
      files: uploadedFiles.map(file => ({ fileId: file.fileId, name: file.name, type: file.type, size: file.size })),
      params: config.params || {},
      userId: installationId
    })
    unprocessed.removeByFiles(uploadedFiles)
  } catch (error) {
    const failedTasks = getTasks()
    const failedItem = failedTasks.find(item => item.id === localId)
    if (failedItem) {
      failedItem.status = 'failed'
      failedItem.statusText = '失败'
      failedItem.errorCode = error.code || 'CREATE_TASK_FAILED'
      failedItem.errorMessage = error.message || '任务创建失败'
      failedItem.completedAt = Date.now()
      saveTasks(failedTasks)
    }
    analytics.track('task_fail', { toolType: config.toolKey, taskId: localId, status: 'failed', errorCode: error.code || 'CREATE_TASK_FAILED' })
    throw error
  }

  const taskId = response.taskId || response.id || localId
  const startedAt = response.startedAt || Date.now()
  const item = Object.assign({}, pendingItem, response, {
    id: taskId,
    taskId,
    startedAt,
    status: response.status || 'processing',
    statusText: statusText(response.status || 'processing'),
    progress: response.progress === undefined ? 15 : response.progress
  })
  const tasks = getTasks().filter(task => task.id !== localId)
  tasks.unshift(item)
  saveTasks(tasks.slice(0, 50))
  if (typeof config.onProcessing === 'function') config.onProcessing(item)
  if (typeof config.onCreated === 'function') await config.onCreated(item)
  if (config.returnAfterCreate) return item

  let remoteResult = null
  if (api.MOCK_MODE) {
    await new Promise(resolve => setTimeout(resolve, MOCK_DURATION))
    remoteResult = { status: 'success', progress: 100, outputSize: Math.max(1, Math.round(item.fileSize * 0.82)) }
  } else {
    let networkErrors = 0
    for (let attempt = 0; attempt < 150; attempt += 1) {
      const delay = Math.min(5000, Math.round(1200 * Math.pow(1.08, attempt)))
      await new Promise(resolve => setTimeout(resolve, delay))
      try {
        remoteResult = await api.getTaskStatus(taskId)
        networkErrors = 0
      } catch (error) {
        networkErrors += 1
        if (networkErrors >= 5) throw error
        continue
      }
      const currentTasks = getTasks()
      const current = currentTasks.find(task => task.id === taskId)
      if (current && remoteResult) {
        Object.assign(current, remoteResult, { statusText: statusText(remoteResult.status) })
        saveTasks(currentTasks)
      }
      if (remoteResult.status === 'success' || remoteResult.status === 'failed') break
    }
    if (!remoteResult || (remoteResult.status !== 'success' && remoteResult.status !== 'failed')) {
      remoteResult = { status: 'failed', progress: item.progress, errorCode: 'TASK_TIMEOUT', errorMessage: '任务处理超时，可稍后在文件页刷新查看' }
    }
  }

  const latest = getTasks()
  let target = latest.find(task => task.id === taskId)
  if (!target) {
    target = item
    latest.unshift(target)
  }
  Object.assign(target, remoteResult || {}, {
    status: remoteResult && remoteResult.status ? remoteResult.status : 'processing',
    statusText: statusText(remoteResult && remoteResult.status ? remoteResult.status : 'processing')
  })
  target.progress = remoteResult && remoteResult.progress !== undefined ? remoteResult.progress : target.progress
  if (target.status === 'success' || target.status === 'failed') {
    target.completedAt = remoteResult.completedAt || Date.now()
    target.duration = target.completedAt - target.startedAt
  }
  target.outputSize = remoteResult && remoteResult.outputSize ? remoteResult.outputSize : 0
  target.errorCode = remoteResult && remoteResult.errorCode ? remoteResult.errorCode : ''
  target.errorMessage = remoteResult && remoteResult.errorMessage ? remoteResult.errorMessage : ''
  saveTasks(latest.slice(0, 50))

  if (target.status === 'success') analytics.track('task_success', { toolType: target.toolType, taskId: target.id, fileType: target.fileType, fileSize: target.fileSize, duration: target.duration, status: 'success' })
  if (target.status === 'failed') {
    analytics.track('task_fail', { toolType: target.toolType, taskId: target.id, fileType: target.fileType, fileSize: target.fileSize, duration: target.duration, status: 'failed', errorCode: target.errorCode })
    const error = new Error(target.errorMessage || '任务处理失败')
    error.code = target.errorCode || 'TASK_FAILED'
    throw error
  }
  return target
}

async function deleteTask(id) {
  if (!api.MOCK_MODE && !String(id).startsWith('local-')) await api.deleteTask(id)
  saveTasks(getTasks().filter(item => item.id !== id))
}

async function listTasks() {
  const localUnprocessed = unprocessed.list()
  let tasks
  if (api.MOCK_MODE) tasks = getTasks()
  else {
    const response = await api.getTaskList()
    tasks = Array.isArray(response) ? response : ((response && (response.tasks || response.list)) || [])
    const local = getTasks().filter(item => String(item.id).startsWith('local-') &&
      ['pending', 'failed'].includes(item.status) && Date.now() - Number(item.createdAt || 0) < 24 * 60 * 60 * 1000)
    tasks = local.concat(tasks)
  }
  return localUnprocessed.concat(tasks).sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0))
}

function updateTaskSnapshot(id, snapshot) {
  const taskId = String(id || '')
  if (!taskId) return null
  const tasks = getTasks()
  const current = tasks.find(item => String(item.id || item.taskId) === taskId)
  if (!current) return null
  const previousStatus = current.status
  Object.assign(current, snapshot || {}, { id: current.id || taskId, taskId: current.taskId || taskId })
  if (current.status) current.statusText = statusText(current.status)
  if ((current.status === 'success' || current.status === 'failed') && !current.completedAt) {
    current.completedAt = Date.now()
    current.duration = Math.max(0, current.completedAt - (current.startedAt || current.createdAt || current.completedAt))
  }
  saveTasks(tasks.slice(0, 50))
  if (previousStatus !== current.status && current.status === 'success') {
    analytics.track('task_success', { toolType: current.toolType, taskId: current.id, fileType: current.fileType, fileSize: current.fileSize, duration: current.duration, status: 'success' })
  }
  if (previousStatus !== current.status && current.status === 'failed') {
    analytics.track('task_fail', { toolType: current.toolType, taskId: current.id, fileType: current.fileType, fileSize: current.fileSize, duration: current.duration, status: 'failed', errorCode: current.errorCode || 'TASK_FAILED' })
  }
  return current
}

module.exports = { getTasks, listTasks, submitTask, updateTaskSnapshot, deleteTask }

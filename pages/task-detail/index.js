const createShareablePage = require('../../utils/share')
const api = require('../../utils/api')
const taskStore = require('../../utils/task')
const analytics = require('../../utils/analytics')
const resultRewardAd = require('../../utils/result-reward-ad')
const imageResult = require('../../utils/image-result')

const DOCUMENT_EXTENSIONS = ['doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'pdf', 'jpg', 'jpeg', 'png', 'webp']

function formatSize(bytes) {
  const size = Number(bytes) || 0
  if (size < 1024) return size + 'B'
  if (size < 1024 * 1024) return (size / 1024).toFixed(1) + 'KB'
  return (size / 1024 / 1024).toFixed(2) + 'MB'
}

function normalizeFiles(info, currentTask) {
  const source = info && Array.isArray(info.files) && info.files.length ? info.files : (info && info.path ? [info] : [])
  if (!source.length && info && info.mock) {
    const originalName = String((currentTask && (currentTask.sourceFileName || currentTask.sourceName)) || '处理文件')
    const extension = String(currentTask && currentTask.toolType || '') === 'pdf-to-image' ? 'jpg' : 'pdf'
    return [{
      name: '处理结果.' + extension,
      extension,
      typeLabel: extension.toUpperCase(),
      sizeText: formatSize((currentTask && currentTask.outputSize) || 1024 * 1024),
      canPreview: DOCUMENT_EXTENSIONS.indexOf(extension) > -1,
      mock: true,
      sourceName: originalName
    }]
  }
  return source.map((file, index) => {
    const name = String(file.name || ('结果文件' + (index + 1)))
    const extension = (name.split('.').pop() || '').toLowerCase()
    return Object.assign({}, file, {
      index: file.index === undefined ? index : file.index,
      name,
      extension,
      typeLabel: extension ? extension.toUpperCase() : 'FILE',
      sizeText: file.sizeText || formatSize(file.size),
      isImage: imageResult.isImage({ extension }),
      canPreview: DOCUMENT_EXTENSIONS.indexOf(extension) > -1
    })
  })
}

function formatDateTime(value) {
  if (!value) return '—'
  if (typeof value === 'string' && value.length > 15) return value.replace('T', ' ').slice(0, 19)
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return String(value)
  const pad = item => String(item).padStart(2, '0')
  return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate()) + ' ' + pad(date.getHours()) + ':' + pad(date.getMinutes()) + ':' + pad(date.getSeconds())
}

function formatDuration(ms) {
  const value = Number(ms) || 0
  if (value <= 0) return '处理中'
  if (value < 1000) return (value / 1000).toFixed(1) + ' 秒'
  return (value / 1000).toFixed(1) + ' 秒'
}

function statusLabel(status) {
  return status === 'success' ? '已完成' : status === 'failed' ? '失败' : status === 'pending' ? '等待处理' : '处理中'
}

function clampProgress(value) {
  return Math.max(1, Math.min(100, Number(value) || 5))
}

function errorText(error) {
  return String((error && (error.errMsg || error.message)) || '')
}

createShareablePage({
  data: {
    rewardAdEnabled: resultRewardAd.isEnabled(),
    taskId: '', task: {}, files: [], loading: true, outputLoading: false, outputError: '',
    statusClass: 'processing', statusText: '处理中', statusTitle: '正在处理', statusSubtitle: '任务已创建，请稍候…',
    heroIcon: '…', progress: 5, startTimeText: '—', durationText: '处理中',
    isProcessing: true, isSuccess: false, isFailed: false, busyIndex: -1,
    textContent: '', textPages: [], textPageLabels: [], textPageIndex: 0, currentTextPage: { label: '', content: '' }
  },
  onLoad(options) {
    this.disposed = false
    this.resultRewardAd = resultRewardAd.createResultRewardAd()
    this.setData({ taskId: String((options && options.taskId) || '') })
    this.loadTask()
  },
  onShow() {
    if (this.data.taskId && this.data.isProcessing) this.schedulePoll(400)
  },
  onHide() { this.clearPoll() },
  onUnload() {
    this.disposed = true
    this.clearPoll()
    if (this.resultRewardAd) this.resultRewardAd.destroy()
  },
  clearPoll() {
    if (this.pollTimer) clearTimeout(this.pollTimer)
    this.pollTimer = null
  },
  schedulePoll(delay) {
    this.clearPoll()
    if (this._pageDisposed || this._pageVisible === false) return
    this.pollTimer = setTimeout(() => this.refreshTask(), Number(delay) || 1800)
  },
  localTask() {
    return taskStore.getTasks().find(item => String(item.id || item.taskId) === this.data.taskId)
  },
  setTaskView(value) {
    const current = Object.assign({}, this.data.task || {}, value || {})
    const status = current.status || 'processing'
    const progress = clampProgress(status === 'success' ? 100 : current.progress)
    const isProcessing = status === 'pending' || status === 'processing'
    const isSuccess = status === 'success'
    const isFailed = status === 'failed'
    const duration = current.duration || ((current.completedAt || 0) - (current.startedAt || 0))
    let statusTitle = '正在处理'
    let statusSubtitle = '任务已创建，请稍候…'
    let heroIcon = '…'
    if (status === 'pending') statusTitle = '等待处理'
    if (isProcessing && status !== 'pending') statusSubtitle = '已处理 ' + progress + '%，请稍候…'
    if (isSuccess) {
      statusTitle = '转换完成'
      statusSubtitle = (this.data.files.length || current.resultCount || 1) + '个文件已成功生成 · 用时 ' + formatDuration(duration)
      heroIcon = '✓'
    }
    if (isFailed) {
      statusTitle = '处理失败'
      statusSubtitle = current.errorMessage || '任务处理未完成，请稍后重试'
      heroIcon = '!'
    }
    this.setData({
      task: current,
      statusClass: status,
      statusText: statusLabel(status),
      statusTitle,
      statusSubtitle,
      heroIcon,
      progress,
      startTimeText: formatDateTime(current.startedAt || current.createdAt || current.createdTime),
      durationText: isProcessing ? '处理中' : formatDuration(duration),
      isProcessing,
      isSuccess,
      isFailed
    })
  },
  async loadTask() {
    if (!this.data.taskId) {
      this.setData({ loading: false, isProcessing: false, isFailed: true, statusClass: 'failed', statusText: '失败', statusTitle: '无法加载任务', statusSubtitle: '缺少任务标识' })
      return
    }
    const local = this.localTask()
    if (local) this.setTaskView(local)
    await this.refreshTask(true)
  },
  async refreshTask(initial) {
    if (this._pageDisposed || this._pageVisible === false) return
    if (this.refreshing) { this.schedulePoll(400); return }
    this.refreshing = true
    if (initial) this.setData({ loading: true })
    try {
      const local = this.localTask()
      let snapshot = local || { id: this.data.taskId, taskId: this.data.taskId, status: 'processing', progress: 5 }
      const remote = await api.getTaskStatus(this.data.taskId)
      snapshot = Object.assign({}, snapshot, remote || {})
      const saved = taskStore.updateTaskSnapshot(this.data.taskId, snapshot)
      if (this._pageDisposed || this._pageVisible === false) return
      this.setTaskView(saved || snapshot)
      this.setData({ loading: false })
      if (snapshot.status === 'success') {
        await this.loadOutput()
      } else if (snapshot.status === 'failed') {
        this.clearPoll()
      } else {
        this.schedulePoll(1800)
      }
    } catch (error) {
      if (this._pageDisposed || this._pageVisible === false) return
      this.setData({ loading: false })
      if (this.data.task && this.data.isProcessing) {
        this.setData({ outputError: errorText(error) || '状态同步失败，正在重试…' })
        this.schedulePoll(2200)
      } else {
        this.setData({ isFailed: true, statusClass: 'failed', statusTitle: '任务状态加载失败', statusSubtitle: errorText(error) || '请稍后重试' })
      }
    } finally {
      this.refreshing = false
    }
  },
  async loadOutput() {
    if (!this.data.taskId || this.data.outputLoading) return
    this.setData({ outputLoading: true, outputError: '' })
    try {
      const info = await api.downloadResult(this.data.taskId)
      if (this._pageDisposed) return
      const files = normalizeFiles(info, this.data.task)
      this.setData({ files, outputLoading: false })
      const textFile = files.find(file => file.extension === 'txt')
      if (textFile && !resultRewardAd.isEnabled()) await this.loadTextResult(textFile)
      this.setTaskView(this.data.task)
    } catch (error) {
      if (this._pageDisposed) return
      this.setData({ outputLoading: false, outputError: errorText(error) || '输出文件加载失败，请稍后重试' })
    }
  },
  async loadTextResult(file) {
    try {
      const downloaded = await api.downloadToTemp(file)
      const content = await new Promise((resolve, reject) => wx.getFileSystemManager().readFile({ filePath: downloaded.tempFilePath, encoding: 'utf8', success: result => resolve(result.data || ''), fail: reject }))
      if (this.disposed) return
      const chunks = String(content).split(/=====\s*第\s*(\d+)\s*页\s*=====\s*/).filter(Boolean)
      const pages = []
      if (chunks.length >= 2) {
        for (let index = 0; index < chunks.length; index += 2) pages.push({ label: '第 ' + chunks[index] + ' 页', content: chunks[index + 1] || '' })
      } else if (content) pages.push({ label: '全部文字', content: String(content) })
      this.setData({ textContent: String(content), textPages: pages, textPageLabels: pages.map(item => item.label), textPageIndex: 0, currentTextPage: pages[0] || { label: '', content: '' } })
    } catch (error) {
      if (!this.disposed) {
        this.setData({ textContent: '', textPages: [], textPageLabels: [] })
        wx.showToast({ title: '文字结果读取失败，请重新打开', icon: 'none' })
      }
    }
  },
  changeTextPage(event) { const index = Number(event.detail.value) || 0; this.setData({ textPageIndex: index, currentTextPage: this.data.textPages[index] || { label: '', content: '' } }) },
  copyText() {
    if (!this.data.textContent) return
    wx.setClipboardData({ data: this.data.textContent, success: () => wx.showToast({ title: '已复制全部文字', icon: 'none' }) })
  },
  retryLoad() { this.setData({ outputError: '' }); this.refreshTask(true) },
  async openOne(event) {
    const index = Number(event.currentTarget.dataset.index)
    const file = this.data.files[index]
    if (!file || this.data.busyIndex >= 0) return
    this.setData({ busyIndex: index })
    analytics.track('result_preview', { toolType: this.data.task.toolType, taskId: this.data.taskId, status: 'success' })
    try {
      if (file.mock) {
        wx.showModal({ title: 'Mock 模式', content: '当前为演示模式，没有可打开的真实文件。切换到真实服务后即可打开处理结果。', showCancel: false })
        return
      }
      if (DOCUMENT_EXTENSIONS.indexOf(file.extension) === -1 && file.extension !== 'txt') throw new Error('当前格式暂不支持直接打开')
      if (!this.resultRewardAd || !(await this.resultRewardAd.request()) || this.disposed) return
      if (file.extension === 'txt') {
        await this.loadTextResult(file)
        return
      }
      if (imageResult.isImage(file)) {
        await imageResult.preview(file)
        return
      }
      const result = await api.downloadToTemp(file)
      if (this.disposed) return
      if (/^(jpg|jpeg|png)$/.test(file.extension)) {
        await new Promise((resolve, reject) => wx.previewImage({ current: result.tempFilePath, urls: [result.tempFilePath], success: resolve, fail: reject }))
      } else {
        await new Promise((resolve, reject) => wx.openDocument({ filePath: result.tempFilePath, fileType: file.extension, showMenu: true, success: resolve, fail: reject }))
      }
    } catch (error) {
      wx.showToast({ title: errorText(error) || '打开失败', icon: 'none' })
    } finally {
      if (!this.disposed) this.setData({ busyIndex: -1 })
    }
  },
  async saveImage(event) {
    const index = Number(event.currentTarget.dataset.index)
    const file = this.data.files[index]
    if (!file || !imageResult.isImage(file) || this.data.busyIndex >= 0) return
    this.setData({ busyIndex: index })
    try {
      if (!this.resultRewardAd || !(await this.resultRewardAd.request()) || this.disposed) return
      await imageResult.save(file)
      wx.showToast({ title: '已保存到相册' })
    } catch (error) { imageResult.saveError(error) }
    finally { if (!this.disposed) this.setData({ busyIndex: -1 }) }
  },
  async saveAllImages() {
    const files = this.data.files.filter(file => imageResult.isImage(file))
    if (!files.length || this.data.busyIndex >= 0) return
    this.setData({ busyIndex: this.data.files.length })
    let saved = 0
    try {
      if (!this.resultRewardAd || !(await this.resultRewardAd.request()) || this.disposed) return
      for (const file of files) { if (this.disposed) break; await imageResult.save(file); saved += 1 }
      wx.showToast({ title: '已保存' + saved + '张图片' })
    } catch (error) {
      if (saved) wx.showToast({ title: '已保存' + saved + '张，其余未完成', icon: 'none' })
      else imageResult.saveError(error)
    } finally { if (!this.disposed) this.setData({ busyIndex: -1 }) }
  },
  openFiles() { wx.switchTab({ url: '/pages/files/index' }) },
  goHome() { wx.switchTab({ url: '/pages/home/index' }) }
})

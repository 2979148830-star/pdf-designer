const createShareablePage = require('../../utils/share')
const api = require('../../utils/api')
const analytics = require('../../utils/analytics')
const resultRewardAd = require('../../utils/result-reward-ad')
const imageResult = require('../../utils/image-result')
const savedResults = require('../../utils/saved-results')

const DOCUMENT_EXTENSIONS = ['doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'pdf']

function runtimePlatform() {
  try {
    if (wx.getDeviceInfo) return wx.getDeviceInfo().platform || ''
    return wx.getSystemInfoSync().platform || ''
  } catch (error) {
    return ''
  }
}

function modal(options) {
  return new Promise(resolve => wx.showModal(Object.assign({}, options, {
    success: resolve,
    fail: () => resolve({ confirm: false, cancel: true })
  })))
}

function errorMessage(error) {
  return String((error && (error.errMsg || error.message)) || '')
}

function isCancelled(error) {
  return /cancel/i.test(errorMessage(error))
}

function safeShareName(name, extension) {
  let value = String(name || '').replace(/[\\/:*?"<>|\r\n]/g, '_').trim()
  if (!value) value = '处理结果' + (extension ? '.' + extension : '')
  const suffix = value.lastIndexOf('.') > 0 ? value.slice(value.lastIndexOf('.')) : (extension ? '.' + extension : '')
  if (value.length > 80) value = value.slice(0, Math.max(1, 80 - suffix.length)) + suffix
  return value
}

function formatSize(bytes) {
  const size = Number(bytes) || 0
  if (size < 1024) return size + 'B'
  if (size < 1024 * 1024) return (size / 1024).toFixed(1) + 'KB'
  return (size / 1024 / 1024).toFixed(2) + 'MB'
}

function normalizeFiles(info) {
  const source = info && Array.isArray(info.files) && info.files.length ? info.files : (info && info.path ? [info] : [])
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

createShareablePage({
  data: {
    rewardAdEnabled: resultRewardAd.isEnabled(),
    taskId: '',
    task: null,
    files: [],
    loading: true,
    error: '',
    busyIndex: -1,
    busyAction: ''
  },
  onLoad(options) {
    this.disposed = false
    this.resultRewardAd = resultRewardAd.createResultRewardAd()
    const taskId = String((options && options.taskId) || '')
    this.setData({ taskId })
    this.loadResult()
  },
  onUnload() {
    this.disposed = true
    if (this.resultRewardAd) this.resultRewardAd.destroy()
  },
  async loadResult() {
    const generation = this._loadGeneration = (this._loadGeneration || 0) + 1
    if (this.disposed || this._pageDisposed) return
    if (!this.data.taskId) {
      this.setData({ loading: false, error: '缺少任务标识，无法加载结果' })
      return
    }
    this.setData({ loading: true, error: '' })
    try {
      const [task, info] = await Promise.all([
        api.getTaskStatus(this.data.taskId),
        api.downloadResult(this.data.taskId)
      ])
      const files = normalizeFiles(info)
      if (this.disposed || this._pageDisposed || generation !== this._loadGeneration) return
      if (!files.length) throw new Error('没有找到已生成的结果文件')
      this.setData({ task, files, loading: false })
    } catch (error) {
      if (this.disposed || this._pageDisposed || generation !== this._loadGeneration) return
      const cached = savedResults.taskFiles(this.data.taskId)
      if (cached.length && ['TASK_NOT_FOUND', 'HTTP_404', 'CLOUD_TIMEOUT', 'CLOUD_UNAVAILABLE'].includes(error.code)) {
        this.setData({ task: { toolName: '本地缓存' }, files: normalizeFiles({ files: cached }), loading: false })
        return
      }
      this.setData({ loading: false, error: error.message || '结果加载失败，请稍后重试' })
    }
  },
  beginAction(index, action) {
    if (this.data.busyIndex >= 0) return false
    this.setData({ busyIndex: index, busyAction: action })
    return true
  },
  endAction() {
    if (!this.disposed) this.setData({ busyIndex: -1, busyAction: '' })
  },
  async downloadFile(file) {
    const cached = savedResults.find(this.data.taskId, file.index)
    if (cached) return Object.assign({}, file, { tempFilePath: cached.tempFilePath })
    wx.showLoading({ title: '下载结果中', mask: true })
    try {
      return await api.downloadToTemp(file)
    } finally {
      wx.hideLoading()
    }
  },
  openDocumentMenu(filePath, file) {
    return new Promise((resolve, reject) => wx.openDocument({
      filePath,
      fileType: file.extension,
      showMenu: true,
      success: resolve,
      fail: reject
    }))
  },
  shareDownloadedFile(filePath, file) {
    const supported = typeof wx.shareFileMessage === 'function' && (!wx.canIUse || wx.canIUse('shareFileMessage'))
    if (!supported) return Promise.reject(new Error('当前微信版本不支持直接发送文件'))
    return new Promise((resolve, reject) => wx.shareFileMessage({
      filePath,
      fileName: safeShareName(file.name, file.extension),
      success: resolve,
      fail: reject
    }))
  },
  async showShareFallback(filePath, file) {
    if (!file.canPreview) {
      await modal({
        title: '文件发送未完成',
        content: '请更新微信后重试。也可以在手机真机版中将文件发送给“文件传输助手”，再从聊天中保存到手机。',
        showCancel: false
      })
      return
    }
    const choice = await modal({
      title: '改用文件菜单发送',
      content: '将为你打开文件。请点击预览页右上角“…”并选择“发送给朋友”。',
      cancelText: '取消',
      confirmText: '打开文件'
    })
    if (choice.confirm) await this.openDocumentMenu(filePath, file)
  },
  async openFile(event) {
    const index = Number(event.currentTarget.dataset.index)
    const file = this.data.files[index]
    if (!file || !this.beginAction(index, 'open')) return
    analytics.track('result_preview', { toolType: this.data.task && this.data.task.toolType, taskId: this.data.taskId, status: 'success' })
    try {
      if (!file.canPreview && !imageResult.isImage(file)) throw new Error('当前格式暂不支持直接打开')
      if (!this.resultRewardAd || !(await this.resultRewardAd.request()) || this.disposed) return
      if (imageResult.isImage(file)) { await imageResult.preview(file, () => !this.disposed && this._pageVisible !== false); return }
      const result = await this.downloadFile(file)
      if (this.disposed) return
      if (/^(jpg|jpeg|png)$/.test(file.extension)) {
        await new Promise((resolve, reject) => wx.previewImage({ current: result.tempFilePath, urls: [result.tempFilePath], success: resolve, fail: reject }))
      } else if (file.canPreview) {
        await this.openDocumentMenu(result.tempFilePath, file)
      } else {
        throw new Error('当前格式暂不支持直接打开')
      }
    } catch (error) {
      if (!this.disposed && this._pageVisible !== false && !isCancelled(error)) wx.showToast({ title: error.message || '打开失败', icon: 'none' })
    } finally {
      this.endAction()
    }
  },
  async saveOne(event) {
    const index = Number(event.currentTarget.dataset.index)
    const file = this.data.files[index]
    if (!file || !this.beginAction(index, 'save')) return
    analytics.track('result_save', { toolType: this.data.task && this.data.task.toolType, taskId: this.data.taskId, status: 'success' })
    try {
      if (imageResult.isImage(file)) {
        if (!this.resultRewardAd || !(await this.resultRewardAd.request()) || this.disposed) return
        if (!(await imageResult.save(file, () => !this.disposed && this._pageVisible !== false))) return
        if (this.disposed || this._pageVisible === false) return
        wx.showToast({ title: '已保存到相册' })
        return
      }
      const result = await this.downloadFile(file)
      if (this.disposed || this._pageVisible === false) return
      if (file.canPreview) {
        const choice = await modal({
          title: '保存到手机',
          content: '小程序不能直接写入手机“下载”目录。接下来请在文件预览页点击右上角“…”并选择系统提供的保存方式，或选择“用其他应用打开”。',
          cancelText: '取消',
          confirmText: '打开文件'
        })
        if (choice.confirm && !this.disposed && this._pageVisible !== false) await this.openDocumentMenu(result.tempFilePath, file)
      } else {
        const choice = await modal({
          title: '导出文件',
          content: '当前格式不能直接预览。可先发送给“文件传输助手”或微信好友，再从聊天中保存到手机。',
          cancelText: '取消',
          confirmText: '发送文件'
        })
        if (choice.confirm && !this.disposed && this._pageVisible !== false) {
          if (runtimePlatform() === 'devtools') {
            await modal({ title: '请在手机上操作', content: '开发者工具无法拉起微信好友列表，请使用真机预览或体验版测试。', showCancel: false })
          } else {
            await this.shareDownloadedFile(result.tempFilePath, file)
          }
        }
      }
    } catch (error) {
      if (!this.disposed && this._pageVisible !== false && !isCancelled(error)) {
        if (imageResult.isImage(file)) imageResult.saveError(error)
        else wx.showToast({ title: errorMessage(error) || '导出未完成', icon: 'none' })
      }
    } finally {
      this.endAction()
    }
  },
  async saveAll() {
    if (!this.data.files.length || !this.beginAction(this.data.files.length, 'saveAll')) return
    const savedPaths = []
    try {
      for (const file of this.data.files) {
        if (this.disposed || this._pageVisible === false) return
        const result = await this.downloadFile(file)
        if (this.disposed || this._pageVisible === false) return
        const saved = await savedResults.save(this.data.taskId, file, result)
        savedPaths.push(saved.tempFilePath)
      }
      analytics.track('result_save', { toolType: this.data.task && this.data.task.toolType, taskId: this.data.taskId, status: 'success' })
      if (!this.disposed && this._pageVisible !== false) wx.showModal({ title: '已保存到小程序', content: '已缓存 ' + savedPaths.length + ' 个文件，可在“文件”页的“本地缓存”中再次打开；如需导出到手机，请逐个点击“保存/导出”。', showCancel: false })
    } catch (error) {
      if (!this.disposed && this._pageVisible !== false) wx.showToast({ title: error.message || '批量保存失败', icon: 'none' })
    } finally {
      this.endAction()
    }
  },
  async share(event) {
    const index = Number(event.currentTarget.dataset.index)
    const file = this.data.files[index]
    if (!file || !this.beginAction(index, 'share')) return
    analytics.track('result_share', { toolType: this.data.task && this.data.task.toolType, taskId: this.data.taskId, status: 'success' })
    try {
      const result = await this.downloadFile(file)
      if (this.disposed || this._pageVisible === false) return
      if (runtimePlatform() === 'devtools') {
        await modal({
          title: '请在手机上分享',
          content: '开发者工具无法拉起微信好友列表。请使用真机预览或体验版，点击“发送好友”即可选择微信好友或文件传输助手。',
          showCancel: false
        })
        return
      }
      try {
        await this.shareDownloadedFile(result.tempFilePath, file)
      } catch (shareError) {
        if (!isCancelled(shareError)) await this.showShareFallback(result.tempFilePath, file)
      }
    } catch (error) {
      if (!this.disposed && this._pageVisible !== false && !isCancelled(error)) wx.showToast({ title: errorMessage(error) || '分享未完成', icon: 'none' })
    } finally {
      this.endAction()
    }
  },
  openFiles() {
    wx.switchTab({ url: '/pages/files/index' })
  },
  goHome() {
    wx.switchTab({ url: '/pages/home/index' })
  }
})

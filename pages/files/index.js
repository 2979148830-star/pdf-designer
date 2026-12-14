const createShareablePage = require('../../utils/share')
const topSafeArea = require('../../utils/top-safe-area')
const task = require('../../utils/task')
const analytics = require('../../utils/analytics')
const api = require('../../utils/api')
const { openTaskDetail } = require('../../utils/result-navigation')
const unprocessed = require('../../utils/unprocessed')
const { IMAGE_TOOLS } = require('../../utils/image-tools')
const savedResults = require('../../utils/saved-results')

createShareablePage({
  data: {
    cachedTasks: [], cacheBusyTaskId: '',
    tasks: [], filteredTasks: [], activeFilter: 'all', filters: [], searchKeyword: '', batchMode: false,
    selectedIds: [], selectedSuccessCount: 0, allSelected: false, batchBusy: false, batchAction: '',
    busyTaskId: '', busyAction: ''
  },
  onLoad() { topSafeArea.init(this) },
  onPageScroll(event) { topSafeArea.onScroll(this, event) },
  onShow() {
    this.setData({ cachedTasks: savedResults.tasks() })
    if (this.getTabBar()) this.getTabBar().setData({ selected: 2 })
    this.loadTasks()
  },
  openCached(event) {
    const taskId = event.currentTarget.dataset.id
    if (taskId) wx.navigateTo({ url: '/pages/result/index?taskId=' + encodeURIComponent(taskId) })
  },
  async removeCached(event) {
    const taskId = event.currentTarget.dataset.id
    if (!taskId || this.data.cacheBusyTaskId) return
    const confirmed = await new Promise(resolve => wx.showModal({ title: '删除本地缓存', content: '将删除这条任务在小程序内缓存的文件，已导出的文件不会受影响。是否继续？', confirmColor: '#EF4444', success: result => resolve(result.confirm), fail: () => resolve(false) }))
    if (!confirmed || this._pageDisposed || this._pageVisible === false || this.data.cacheBusyTaskId) return
    this.setData({ cacheBusyTaskId: taskId })
    try {
      const result = await savedResults.removeTask(taskId)
      if (!this._pageDisposed && this._pageVisible !== false) wx.showToast({ title: result.failed ? '部分缓存未删除，请重试' : '本地缓存已删除', icon: result.failed ? 'none' : 'success' })
    } catch (error) {
      if (!this._pageDisposed && this._pageVisible !== false) wx.showToast({ title: '缓存删除失败，请重试', icon: 'none' })
    } finally {
      if (!this._pageDisposed) this.setData({ cacheBusyTaskId: '', cachedTasks: savedResults.tasks() })
    }
  },
  async onPullDownRefresh() {
    await this.loadTasks()
    wx.stopPullDownRefresh()
  },
  async loadTasks() {
    const generation = this._loadGeneration = (this._loadGeneration || 0) + 1
    try {
      const tasks = await task.listTasks()
      if (this._pageDisposed || generation !== this._loadGeneration) return
      const taskIds = tasks.map(item => item.id)
      const selectedIds = this.data.selectedIds.filter(id => taskIds.indexOf(id) > -1)
      this.setData({ tasks, selectedIds }, () => this.applyFilter(this.data.activeFilter))
    } catch (error) {
      if (!this._pageDisposed && this._pageVisible !== false && generation === this._loadGeneration) wx.showToast({ title: '任务记录加载失败', icon: 'none' })
    }
  },
  setFilter(event) { this.applyFilter(event.currentTarget.dataset.filter) },
  searchTasks(event) { this.setData({ searchKeyword: event.detail.value }, () => this.applyFilter(this.data.activeFilter)) },
  clearSearch() { this.setData({ searchKeyword: '' }, () => this.applyFilter(this.data.activeFilter)) },
  applyFilter(filter) {
    const tasks = this.data.tasks
    const keyword = this.data.searchKeyword.trim().toLowerCase()
    const selectedIds = this.data.selectedIds
    const statusTasks = filter === 'all' ? tasks : tasks.filter(item => filter === 'processing' ? (item.status === 'pending' || item.status === 'processing') : item.status === filter)
    const filteredTasks = statusTasks.filter(item => !keyword || `${item.toolName || ''}${item.sourceFileName || item.sourceName || ''}`.toLowerCase().includes(keyword)).map(item => Object.assign({}, item, {
      isImageTask: IMAGE_TOOLS.some(tool => tool.key === item.toolType || tool.key === item.toolKey),
      selected: selectedIds.indexOf(item.id) > -1,
      canSelect: item.status !== 'processing' && item.status !== 'pending' && item.status !== 'unprocessed'
    }))
    const count = key => key === 'all' ? tasks.length : tasks.filter(item => key === 'processing' ? (item.status === 'pending' || item.status === 'processing') : item.status === key).length
    const selectable = filteredTasks.filter(item => item.canSelect)
    const selectedSuccessCount = tasks.filter(item => selectedIds.indexOf(item.id) > -1 && item.status === 'success').length
    this.setData({ activeFilter: filter, filteredTasks, selectedSuccessCount, allSelected: Boolean(selectable.length) && selectable.every(item => item.selected), filters: [
      { key: 'all', text: '全部', count: count('all') }, { key: 'unprocessed', text: '未处理', count: count('unprocessed') }, { key: 'processing', text: '处理中', count: count('processing') },
      { key: 'success', text: '已完成', count: count('success') }, { key: 'failed', text: '失败', count: count('failed') }
    ] })
  },
  toggleBatchMode() {
    this.setData({ batchMode: !this.data.batchMode, selectedIds: [], selectedSuccessCount: 0, allSelected: false }, () => this.applyFilter(this.data.activeFilter))
  },
  toggleSelection(event) {
    const id = event.currentTarget.dataset.id
    const item = this.data.tasks.find(taskItem => taskItem.id === id)
    if (!item || item.status === 'processing' || item.status === 'pending' || item.status === 'unprocessed' || this.data.batchBusy) return
    const selectedIds = this.data.selectedIds.indexOf(id) > -1 ? this.data.selectedIds.filter(value => value !== id) : this.data.selectedIds.concat(id)
    this.setData({ selectedIds }, () => this.applyFilter(this.data.activeFilter))
  },
  toggleSelectAll() {
    if (this.data.batchBusy) return
    const visibleIds = this.data.filteredTasks.filter(item => item.canSelect).map(item => item.id)
    const selectedIds = this.data.allSelected
      ? this.data.selectedIds.filter(id => visibleIds.indexOf(id) === -1)
      : Array.from(new Set(this.data.selectedIds.concat(visibleIds)))
    this.setData({ selectedIds }, () => this.applyFilter(this.data.activeFilter))
  },
  async batchDelete() {
    if (!this.data.selectedIds.length || this.data.batchBusy) return
    const confirmed = await new Promise(resolve => wx.showModal({ title: '批量删除任务', content: `确定删除已选择的 ${this.data.selectedIds.length} 条任务及其结果文件吗？`, confirmColor: '#EF4444', success: res => resolve(res.confirm), fail: () => resolve(false) }))
    if (!confirmed) return
    this.setData({ batchBusy: true, batchAction: 'delete' })
    let failed = 0
    wx.showLoading({ title: '正在删除', mask: true })
    for (const id of this.data.selectedIds) {
      try { await task.deleteTask(id) } catch (error) { failed += 1 }
    }
    wx.hideLoading()
    this.setData({ batchBusy: false, batchAction: '', selectedIds: [] })
    await this.loadTasks()
    wx.showToast({ title: failed ? `有${failed}条删除失败` : '批量删除完成', icon: failed ? 'none' : 'success' })
  },
  async saveTaskResults(item) {
    const info = await api.downloadResult(item.id || item.taskId)
    if (info.mock) return 0
    const files = info.files && info.files.length ? info.files : [info]
    let savedCount = 0
    for (let index = 0; index < files.length; index += 1) {
      const fileInfo = Object.assign({}, files[index], { index })
      const taskId = item.id || item.taskId
      if (!savedResults.find(taskId, index)) {
        const downloaded = await api.downloadToTemp(fileInfo)
        await savedResults.save(taskId, fileInfo, downloaded)
      }
      savedCount += 1
    }
    return savedCount
  },
  async batchDownload() {
    if (!this.data.selectedSuccessCount || this.data.batchBusy) return
    const selected = this.data.tasks.filter(item => this.data.selectedIds.indexOf(item.id) > -1 && item.status === 'success')
    if (selected.length > 10) { wx.showToast({ title: '单次最多下载10条任务', icon: 'none' }); return }
    this.setData({ batchBusy: true, batchAction: 'download' })
    let saved = 0
    let failed = 0
    for (let index = 0; index < selected.length; index += 1) {
      wx.showLoading({ title: `下载 ${index + 1}/${selected.length}`, mask: true })
      try { saved += await this.saveTaskResults(selected[index]) } catch (error) { failed += 1 }
    }
    wx.hideLoading()
    if (this._pageDisposed) return
    this.setData({ batchBusy: false, batchAction: '', cachedTasks: savedResults.tasks() })
    wx.showModal({ title: failed ? '批量下载完成' : '全部缓存成功', content: `已缓存 ${saved} 个结果文件${failed ? `，${failed} 条任务下载失败` : ''}。文件位于小程序内部，不会出现在手机文件管理器中；如需导出到手机，请逐条打开结果并点击“保存/导出”。`, showCancel: false })
  },
  beginAction(item, action) {
    if (!item || this.data.busyTaskId) return false
    this.setData({ busyTaskId: item.id, busyAction: action })
    return true
  },
  endAction() { this.setData({ busyTaskId: '', busyAction: '' }) },
  openResult(event) {
    const item = event.currentTarget.dataset.item
    this.openTaskDetail(item)
  },
  continueUnprocessed(item) {
    const source = item && item.currentTarget
      ? this.data.tasks.find(taskItem => String(taskItem.id) === String(item.currentTarget.dataset.id))
      : item
    const record = unprocessed.get(source && source.id) || source
    if (!record || !record.file || !record.resumeRoute) {
      wx.showToast({ title: '原处理页面已失效，请重新选择工具', icon: 'none' })
      return
    }
    unprocessed.setPending(record.id)
    const separator = record.resumeRoute.indexOf('?') > -1 ? '&' : '?'
    wx.navigateTo({
      url: record.resumeRoute + separator + 'unprocessedId=' + encodeURIComponent(record.id),
      fail: () => {
        unprocessed.clearPending()
        wx.showToast({ title: '继续处理页面打开失败', icon: 'none' })
      }
    })
  },
  openTaskDetail(eventOrItem) {
    if (this.data.batchMode || this.data.busyTaskId) return
    const item = eventOrItem && eventOrItem.currentTarget ? eventOrItem.currentTarget.dataset.item : eventOrItem
    if (!item) return
    if (!api.MOCK_MODE && String(item.id || item.taskId).startsWith('local-')) {
      if (item.status === 'pending') wx.showToast({ title: '文件正在上传，请稍后刷新', icon: 'none' })
      else wx.showModal({ title: '任务未创建成功', content: item.errorMessage || '请重新选择工具并重试。', showCancel: false })
      return
    }
    if (item.status === 'unprocessed') {
      this.continueUnprocessed(item)
      return
    }
    openTaskDetail(item.id || item.taskId).catch(() => wx.showToast({ title: '任务详情打开失败', icon: 'none' }))
  },
  showMockResult(action) {
    wx.showModal({ title: 'Mock 任务已完成', content: '当前为 Mock 流程，任务记录已生成；' + action + '需要切换到真实服务模式后使用。', showCancel: false })
  },
  async preview(event) {
    const item = event.currentTarget.dataset.item
    if (!this.beginAction(item, 'preview')) return
    analytics.track('result_preview', { toolType: item.toolType, taskId: item.id, status: item.status })
    try {
      const result = await this.download(item)
      if (result.mock) {
        this.showMockResult('预览结果')
        return
      }
      if (result.name && result.name.toLowerCase().endsWith('.zip')) {
        wx.showModal({ title: '结果为压缩包', content: '该任务包含多个结果文件，请点击“保存”后在文件管理中解压查看。', showCancel: false })
        return
      }
      wx.openDocument({ filePath: result.tempFilePath, fileType: (result.name.split('.').pop() || '').toLowerCase(), showMenu: true, fail: () => wx.showToast({ title: '当前格式暂不可直接预览', icon: 'none' }) })
    } catch (error) {
      wx.showToast({ title: error.message || '预览失败', icon: 'none' })
    } finally {
      this.endAction()
    }
  },
  async save(event) {
    const item = event.currentTarget.dataset.item
    if (!this.beginAction(item, 'save')) return
    analytics.track('result_save', { toolType: item.toolType, taskId: item.id, status: item.status })
    try {
      if (api.MOCK_MODE) {
        this.showMockResult('保存结果')
        return
      }
      const savedCount = await this.saveTaskResults(item)
      if (!this._pageDisposed && this._pageVisible !== false) {
        this.setData({ cachedTasks: savedResults.tasks() })
        wx.showModal({ title: '缓存成功', content: `已缓存 ${savedCount} 个文件，可在本页的“本地缓存”中再次打开；如需导出到手机，请进入结果页点击“保存/导出”。`, showCancel: false })
      }
    } catch (error) {
      wx.showToast({ title: error.message || '保存失败', icon: 'none' })
    } finally {
      this.endAction()
    }
  },
  async share(event) {
    const item = event.currentTarget.dataset.item
    if (!this.beginAction(item, 'share')) return
    analytics.track('result_share', { toolType: item.toolType, taskId: item.id, status: item.status })
    try {
      const result = await this.download(item)
      if (result.mock) {
        this.showMockResult('分享结果')
        return
      }
      if (wx.shareFileMessage) {
        wx.shareFileMessage({ filePath: result.tempFilePath, fileName: result.name, fail: () => wx.showToast({ title: '文件分享未完成', icon: 'none' }) })
      } else {
        wx.openDocument({ filePath: result.tempFilePath, showMenu: true })
      }
    } catch (error) {
      wx.showToast({ title: error.message || '分享失败', icon: 'none' })
    } finally {
      this.endAction()
    }
  },
  async download(item) {
    wx.showLoading({ title: '下载结果中', mask: true })
    try {
      const info = await api.downloadResult(item.id)
      return info.mock ? info : await api.downloadToTemp(info)
    } finally {
      wx.hideLoading()
    }
  },
  remove(event) {
    const id = event.currentTarget.dataset.id
    if (this.data.busyTaskId) return
    const item = this.data.tasks.find(taskItem => taskItem.id === id)
    if (item && item.status === 'unprocessed') {
      wx.showModal({ title: '删除未处理文件', content: '删除后需要重新上传，是否继续？', confirmColor: '#EF4444', success: async res => {
        if (!res.confirm) return
        unprocessed.remove(id)
        await this.loadTasks()
        wx.showToast({ title: '已删除', icon: 'success' })
      } })
      return
    }
    wx.showModal({
      title: '删除任务',
      content: '删除后将无法恢复这条记录和结果文件，是否继续？',
      confirmColor: '#EF4444',
      success: async res => {
        if (!res.confirm || !this.beginAction(item, 'delete')) return
        try {
          await task.deleteTask(id)
          await this.loadTasks()
          wx.showToast({ title: '已删除', icon: 'success' })
        } catch (error) {
          wx.showToast({ title: error.message || '删除失败', icon: 'none' })
        } finally {
          this.endAction()
        }
      }
    })
  }
})

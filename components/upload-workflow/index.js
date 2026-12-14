const { TOOLS } = require('../../utils/constants')
const { chooseDocument, isUserCancel, readPdfMetadata } = require('../../utils/file')
const task = require('../../utils/task')
const analytics = require('../../utils/analytics')
const ADS_CONFIG = require('../../config/ads')
const { openTaskDetail } = require('../../utils/result-navigation')
const uploadProgress = require('../../utils/upload-progress')
const unprocessed = require('../../utils/unprocessed')

Component({
  options: { styleIsolation: 'apply-shared' },
  properties: {
    toolKey: {
      type: String,
      value: '',
      observer(value) { if (value) this.setData({ config: TOOLS[value] || {} }) }
    },
    params: {
      type: Object,
      value: {}
    },
    compactTop: {
      type: Boolean,
      value: false
    }
  },
  data: {
    resultAdsEnabled: ADS_CONFIG.enabled && Boolean(ADS_CONFIG.resultBannerAd),
    config: { title: '', description: '', accept: [], tags: [], action: '开始处理' },
    file: null,
    choosing: false,
    loading: false,
    uploadProgress: -1,
    uploadStage: '',
    state: 'idle',
    stateText: '尚未选择文件'
  },
  lifetimes: {
    attached() {
      this.setData({ config: TOOLS[this.data.toolKey] || {} })
      this.restorePendingFile()
    },
    ready() { this.restorePendingFile() },
    detached() { this._fileGeneration = (this._fileGeneration || 0) + 1 }
  },
  methods: {
    restorePendingFile() {
      const pending = unprocessed.consumePending()
      if (!pending || !pending.file) return
      this.setData({ file: pending.file, state: 'ready', stateText: '已恢复未处理文件' })
      const generation = this._fileGeneration = (this._fileGeneration || 0) + 1
      this.refreshPdfMetadata(pending.file, generation)
    },
    refreshPdfMetadata(file, generation) {
      if (!file || file.type !== 'pdf' || file.pageCount) return
      readPdfMetadata(file).then(metadata => {
        if (!metadata || generation !== this._fileGeneration || !this.data.file || this.data.file.fileId) return
        const data = { file: Object.assign({}, this.data.file, metadata) }
        if (!this.data.loading) data.stateText = '已选择文件 · 共 ' + metadata.pageCount + ' 页'
        this.setData(data)
      })
    },
    async choose() {
      if (this.data.choosing || this.data.loading) return
      const generation = this._fileGeneration = (this._fileGeneration || 0) + 1
      this.setData({ choosing: true })
      try {
        const files = await chooseDocument({ count: 1, extensions: this.data.config.accept || [] })
        if (generation !== this._fileGeneration) return
        const file = files[0]
        this.setData({ file, state: 'ready', stateText: '已选择 1 个文件' })
        this.refreshPdfMetadata(file, generation)
        analytics.track('file_select', { toolType: this.data.toolKey, fileType: file.type, fileSize: file.size })
      } catch (error) {
        if (!isUserCancel(error) && error && error.message) wx.showToast({ title: error.message, icon: 'none' })
      } finally {
        if (generation === this._fileGeneration) this.setData({ choosing: false })
      }
    },
    remove() {
      wx.showModal({ title: '删除文件', content: '确定移除已选择的文件吗？', success: res => { if (res.confirm && this.data.file) { this._fileGeneration = (this._fileGeneration || 0) + 1; analytics.track('file_remove', { toolType: this.data.toolKey, fileType: this.data.file.type, fileSize: this.data.file.size }); this.setData({ file: null, state: 'idle', stateText: '尚未选择文件', choosing: false }) } } })
    },
    async submit() {
      if (!this.data.file || this.data.loading) return
      this.setData({ loading: true, uploadProgress: 0, uploadStage: '准备上传文件', state: 'uploading', stateText: '准备上传文件' })
      uploadProgress.update(0, '准备上传文件')
      try {
        const result = await task.submitTask({
          toolKey: this.data.toolKey,
          toolName: this.data.config.title,
          files: [this.data.file],
          params: this.data.params || {},
          returnAfterCreate: true,
          onUploadProgress: detail => {
            const count = Math.max(1, Number(detail.count) || 1)
            const index = Math.max(0, Number(detail.index) || 0)
            const currentProgress = detail.stage === 'registering' ? 100 : Math.max(0, Math.min(100, Number(detail.progress) || 0))
            const progress = Math.round(((index + currentProgress / 100) / count) * 100)
            const stage = detail.stage === 'registering'
              ? (count > 1 ? '第 ' + (index + 1) + ' / ' + count + ' 个文件已上传，正在校验' : '上传完成，正在校验文件')
              : (count > 1 ? '正在上传第 ' + (index + 1) + ' / ' + count + ' 个文件' : (progress >= 100 ? '上传完成，正在准备任务' : '正在上传文件'))
            if (detail.stage === 'registering') {
              this.setData({ uploadProgress: progress, uploadStage: stage, state: 'uploading', stateText: '正在读取文件内容…' })
              uploadProgress.update(progress, stage)
              return
            }
            this.setData({ uploadProgress: progress, uploadStage: stage, state: 'uploading', stateText: '正在上传 ' + progress + '%' })
            uploadProgress.update(progress, stage)
          },
          onProcessing: () => {
            wx.hideLoading()
            this.setData({ uploadProgress: 100, uploadStage: '上传完成，正在处理', state: 'processing', stateText: '任务处理中' })
            uploadProgress.update(100, '上传完成，正在处理')
          },
          onCreated: item => {
            uploadProgress.clear()
            openTaskDetail(item.id || item.taskId)
          }
        })
        uploadProgress.clear()
        this.setData({ loading: false, uploadProgress: -1, uploadStage: '', state: result.status, stateText: '任务处理中' })
        this.triggerEvent('completed', result)
      } catch (error) {
        wx.hideLoading()
        uploadProgress.clear()
        this.setData({ loading: false, uploadProgress: -1, uploadStage: '', state: 'error', stateText: '处理失败，请重试' })
        this.triggerEvent('error', { message: error && error.message ? error.message : '处理失败' })
        wx.showToast({ title: error.message || '任务创建失败', icon: 'none', duration: 2400 })
      }
    }
  }
})

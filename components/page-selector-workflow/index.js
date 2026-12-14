const { choosePdfLocal, isUserCancel, readPdfMetadata } = require('../../utils/file')
const api = require('../../utils/api')
const task = require('../../utils/task')
const analytics = require('../../utils/analytics')
const { openTaskDetail } = require('../../utils/result-navigation')
const uploadProgress = require('../../utils/upload-progress')
const unprocessed = require('../../utils/unprocessed')

function makePages(total) {
  return Array.from({ length: total }, (_, index) => ({ number: index + 1, selected: false }))
}

function pagesFromFile(file) {
  if (file.pages && file.pages.length) return file.pages.map(page => Object.assign({}, page, { selected: false }))
  return makePages(Number(file.pageCount) || 0)
}

Component({
  options: { styleIsolation: 'apply-shared' },
  properties: { mode: { type: String, value: 'extract' } },
  data: {
    file: null, pages: [], selectedCount: 0, loading: false, uploadProgress: -1, uploadStage: '',
    preparing: false, prepareError: '', preparationProgress: 0, preparationStage: '', preparationUploading: true,
    previewPlaceholders: [0, 1, 2, 3, 4]
  },
  lifetimes: {
    attached() { this.restorePendingFile() },
    ready() { this.restorePendingFile() },
    detached() { this._fileGeneration = (this._fileGeneration || 0) + 1 }
  },
  methods: {
    restorePendingFile() {
      const pending = unprocessed.consumePending()
      if (!pending || !pending.file) return
      this.setData({ file: pending.file, pages: pagesFromFile(pending.file), selectedCount: 0 })
      if (!pending.file.fileId) this.prepareSelectedFile()
    },
    async choose() {
      const generation = this._fileGeneration || 0
      try {
        const files = await choosePdfLocal(1)
        if (generation !== (this._fileGeneration || 0)) return
        const file = files[0]
        if (!file) return
        this.setData({ file, pages: pagesFromFile(file), selectedCount: 0, prepareError: '' })
        analytics.track('file_select', { toolType: this.data.mode === 'delete' ? 'delete-pages' : 'extract-pages', fileType: file.type, fileSize: file.size })
        await this.prepareSelectedFile()
      } catch (error) {
        if (!isUserCancel(error)) wx.showToast({ title: error.message || '文件选择失败', icon: 'none' })
      }
    },
    async prepareSelectedFile() {
      const file = this.data.file
      if (!file) return
      const generation = this._fileGeneration = (this._fileGeneration || 0) + 1
      const toolKey = this.data.mode === 'delete' ? 'delete-pages' : 'extract-pages'
      const recordMeta = { toolKey, toolName: this.data.mode === 'delete' ? '删除页面' : '提取页面', resumeRoute: '/pages/' + toolKey + '/index' }
      this.setData({ preparing: true, prepareError: '', preparationProgress: 0, preparationStage: '正在上传文件', preparationUploading: true })
      readPdfMetadata(file).then(metadata => {
        if (!metadata || generation !== this._fileGeneration || !this.data.preparing || this.data.file.fileId) return
        this.updatePreparedPages(Object.assign({}, this.data.file, metadata))
      })
      try {
        unprocessed.add(file, recordMeta)
        const prepared = await api.ensureUploaded(file, detail => {
          if (generation !== this._fileGeneration) return
          const progress = Math.max(0, Math.min(100, Number(detail.progress) || 0))
          const uploading = detail.stage === 'uploading' && progress < 100
          this.setData({ preparationProgress: progress, preparationUploading: uploading, preparationStage: uploading ? '正在上传文件' : '上传完成，正在读取页面' })
          if (detail.file && (detail.file.pageCount || (detail.file.pages && detail.file.pages.length))) {
            this.updatePreparedPages(Object.assign({}, file, detail.file))
          }
        })
        if (generation !== this._fileGeneration) return
        if (!Number(prepared.pageCount) && !(prepared.pages && prepared.pages.length)) throw new Error('未能读取PDF页数，请重试')
        this.updatePreparedPages(prepared)
        unprocessed.add(prepared, recordMeta)
        this.setData({ preparing: false, preparationStage: '', preparationProgress: 100 })
      } catch (error) {
        if (generation !== this._fileGeneration) return
        this.setData({ preparing: false, prepareError: error.message || '页面读取失败，请重试' })
      }
    },
    updatePreparedPages(file) {
      const selected = new Set(this.data.pages.filter(page => page.selected).map(page => page.number))
      const pages = pagesFromFile(file).map(page => Object.assign({}, page, { selected: selected.has(page.number) }))
      this.setData({ file, pages, selectedCount: pages.filter(page => page.selected).length })
    },
    retryPreparation() { if (!this.data.preparing && this.data.file) return this.prepareSelectedFile() },
    remove() { wx.showModal({ title: '删除文件', content: '确定移除当前 PDF 吗？', success: res => { if (res.confirm && this.data.file) {
      this._fileGeneration = (this._fileGeneration || 0) + 1
      analytics.track('file_remove', { toolType: this.data.mode === 'delete' ? 'delete-pages' : 'extract-pages', fileType: this.data.file.type, fileSize: this.data.file.size })
      unprocessed.removeByFiles([this.data.file])
      this.setData({ file: null, pages: [], selectedCount: 0, preparing: false, prepareError: '', preparationStage: '' })
    } } }) },
    toggle(event) {
      const number = event.detail.number
      const pages = this.data.pages.map(page => page.number === number ? Object.assign({}, page, { selected: !page.selected }) : page)
      this.setData({ pages, selectedCount: pages.filter(page => page.selected).length })
    },
    selectAll() { const pages = this.data.pages.map(page => Object.assign({}, page, { selected: true })); this.setData({ pages, selectedCount: pages.length }) },
    clearAll() { const pages = this.data.pages.map(page => Object.assign({}, page, { selected: false })); this.setData({ pages, selectedCount: 0 }) },
    async submit() {
      if (!this.data.file || !this.data.selectedCount || this.data.loading || this.data.preparing || this.data.prepareError) return
      if (this.data.mode === 'delete' && this.data.selectedCount >= this.data.pages.length) {
        wx.showToast({ title: '至少需要保留1页', icon: 'none' })
        return
      }
      this.setData({ loading: true, uploadProgress: 0, uploadStage: '准备上传文件' })
      uploadProgress.update(0, '准备上传文件')
      const isDelete = this.data.mode === 'delete'
      try {
        await task.submitTask({
          toolKey: isDelete ? 'delete-pages' : 'extract-pages',
          toolName: isDelete ? '删除页面' : '提取页面',
          files: [this.data.file],
          params: { pages: this.data.pages.filter(item => item.selected).map(item => item.number) },
          returnAfterCreate: true,
          onUploadProgress: detail => {
            const count = Math.max(1, Number(detail.count) || 1)
            const index = Math.max(0, Number(detail.index) || 0)
            const currentProgress = detail.stage === 'registering' ? 100 : Math.max(0, Math.min(100, Number(detail.progress) || 0))
            const progress = Math.round(((index + currentProgress / 100) / count) * 100)
            const stage = detail.stage === 'registering'
              ? (count > 1 ? '第 ' + (index + 1) + ' / ' + count + ' 个文件已上传，正在校验' : '上传完成，正在校验文件')
              : (count > 1 ? '正在上传第 ' + (index + 1) + ' / ' + count + ' 个文件' : '正在上传文件')
            this.setData({ uploadProgress: progress, uploadStage: stage })
            uploadProgress.update(progress, stage)
          },
          onProcessing: () => {
            wx.hideLoading()
            this.setData({ uploadProgress: 100, uploadStage: '上传完成，正在处理' })
            uploadProgress.update(100, '上传完成，正在处理')
          },
          onCreated: item => {
            uploadProgress.clear()
            openTaskDetail(item.id || item.taskId)
          }
        })
        uploadProgress.clear()
        this.setData({ loading: false, uploadProgress: -1, uploadStage: '' })
      } catch (error) { wx.hideLoading(); uploadProgress.clear(); this.setData({ loading: false, uploadProgress: -1, uploadStage: '' }); wx.showToast({ title: '处理失败', icon: 'none' }) }
    }
  }
})

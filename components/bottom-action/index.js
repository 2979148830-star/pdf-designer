const uploadProgress = require('../../utils/upload-progress')
Component({
  data: { preparationLocked: false },
  properties: {
    status: { type: String, value: '尚未选择文件' },
    hint: { type: String, value: '请先选择文件' },
    buttonText: { type: String, value: '开始处理' },
    disabled: { type: Boolean, value: true },
    loading: { type: Boolean, value: false },
    uploadProgress: { type: Number, value: -1 },
    uploadStage: { type: String, value: '' }
  },
  lifetimes: {
    attached() {
      this.startUploadProgressTimer()
    },
    detached() {
      this.stopUploadProgressTimer()
    }
  },
  pageLifetimes: {
    show() { this.startUploadProgressTimer() },
    hide() { this.stopUploadProgressTimer() }
  },
  methods: {
    startUploadProgressTimer() {
      if (this._uploadProgressTimer) return
      this.syncUploadProgress()
      this._uploadProgressTimer = setInterval(() => this.syncUploadProgress(), 120)
    },
    stopUploadProgressTimer() {
      if (this._uploadProgressTimer) clearInterval(this._uploadProgressTimer)
      this._uploadProgressTimer = null
    },
    syncUploadProgress() {
      const current = uploadProgress.currentForPage()
      if (current && current.active) {
        this._usingGlobalUploadProgress = true
        if (this.data.preparationLocked !== (current.phase === 'selection')) this.setData({ preparationLocked: current.phase === 'selection' })
        if (this.data.uploadProgress !== current.progress || this.data.uploadStage !== current.stage) {
          this.setData({ uploadProgress: current.progress, uploadStage: current.stage })
        }
      } else if (this._usingGlobalUploadProgress) {
        this._usingGlobalUploadProgress = false
        this.setData({ uploadProgress: -1, uploadStage: '', preparationLocked: false })
      }
    },
    handleSubmit() {
      if (this.data.disabled || this.data.loading || this.data.preparationLocked) return
      this.triggerEvent('submit')
    }
  }
})

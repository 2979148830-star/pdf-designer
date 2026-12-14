const uploadProgress = require('../../utils/upload-progress')
Component({
  properties: {
    title: { type: String, value: '点击选择文件' },
    subtitle: { type: String, value: '支持从微信聊天导入文件' },
    buttonText: { type: String, value: '+ 选择文件' },
    tags: { type: Array, value: [] },
    compact: { type: Boolean, value: false }
  },
  data: { uploadProgress: -1, uploadStage: '' },
  lifetimes: {
    attached() {
      this._uploadProgressTimer = setInterval(() => this.syncUploadProgress(), 120)
    },
    detached() {
      if (this._uploadProgressTimer) clearInterval(this._uploadProgressTimer)
    }
  },
  methods: {
    syncUploadProgress() {
      const current = uploadProgress.currentForPage()
      if (current && current.active) {
        this.setData({ uploadProgress: current.progress, uploadStage: current.stage })
      } else if (this.data.uploadProgress >= 0) {
        this.setData({ uploadProgress: -1, uploadStage: '' })
      }
    },
    noop() {},
    choose() {
      if (this.data.uploadProgress >= 0) return
      this.triggerEvent('choose')
    }
  }
})

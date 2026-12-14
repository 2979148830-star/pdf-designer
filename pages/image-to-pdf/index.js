const createShareablePage = require('../../utils/share')
const { chooseImages } = require('../../utils/file')
const { submitTask } = require('../../utils/workflow')
const analytics = require('../../utils/analytics')
const api = require('../../utils/api')
const MAX_IMAGES = 30
let imageSequence = 0

function safetySummary(images) {
  if (!images.length) return { safetyState: 'idle', safetyText: '图片将在上传后、转换前进行检测' }
  if (images.some(item => item.safetyState === 'checking')) return { safetyState: 'checking', safetyText: '正在准备图片，请稍候…' }
  if (images.some(item => item.safetyState === 'error')) return { safetyState: 'error', safetyText: images.find(item => item.safetyState === 'error').safetyError || '暂时无法处理，请重试或更换图片' }
  if (images.every(item => item.safetyState === 'pass')) return { safetyState: 'pass', safetyText: '图片已准备好，可以开始转换' }
  return { safetyState: 'pending', safetyText: '图片将在转换前完成内容安全检测' }
}

createShareablePage({
  data: { images: [], loading: false, choosingImages: false, checkingSafety: false, uploadProgress: -1, safetyState: 'idle', safetyText: '图片将在上传后、转换前进行检测' },
  async addImages() {
    if (this.data.choosingImages || this.data.loading || this._pageDisposed) return
    if (this.data.checkingSafety) {
      wx.showToast({ title: '请等待当前图片检测完成', icon: 'none' })
      return
    }
    if (this.data.images.length >= MAX_IMAGES) {
      wx.showToast({ title: '最多添加30张图片', icon: 'none' })
      return
    }
    const generation = this._imagePickGeneration = (this._imagePickGeneration || 0) + 1
    this.setData({ choosingImages: true })
    try {
      const files = await chooseImages(Math.min(9, MAX_IMAGES - this.data.images.length))
      if (this._pageDisposed || generation !== this._imagePickGeneration) return
      const now = Date.now()
      const additions = files.map(file => Object.assign({}, file, { id: now + '-' + (++imageSequence), safetyState: 'checking' }))
      const images = this.data.images.concat(additions)
      this.setData(Object.assign({ images, checkingSafety: true, uploadProgress: 0 }, safetySummary(images)))
      files.forEach(file => analytics.track('file_select', { toolType: 'image-to-pdf', fileType: file.type, fileSize: file.size }))
      await this.checkImages(additions.map(item => item.id))
    } catch (error) {} finally { if (!this._pageDisposed && generation === this._imagePickGeneration) this.setData({ choosingImages: false }) }
  },
  async checkImages(ids) {
    const targetIds = ids || this.data.images.filter(item => item.safetyState !== 'pass').map(item => item.id)
    if (!targetIds.length || this._pageDisposed) return
    const generation = this._imageCheckGeneration = (this._imageCheckGeneration || 0) + 1
    const currentCheck = () => !this._pageDisposed && generation === this._imageCheckGeneration
    this.setData({ checkingSafety: true, uploadProgress: 0 })
    for (let index = 0; index < targetIds.length; index += 1) {
      if (!currentCheck()) return
      const id = targetIds[index]
      const current = this.data.images.find(item => item.id === id)
      if (!current) continue
      this.updateImage(id, { safetyState: 'checking', safetyError: '' })
      this.setData({ safetyState: 'checking', safetyText: '正在上传并检测第 ' + (index + 1) + ' / ' + targetIds.length + ' 张图片…' })
      try {
        const uploaded = await api.ensureUploaded(current, detail => {
          if (!currentCheck() || !this.data.images.some(item => item.id === id)) return
          if (detail.stage === 'registering') {
            const overall = Math.round(((index + 0.98) / targetIds.length) * 100)
            this.setData({ uploadProgress: overall, safetyState: 'checking', safetyText: '正在读取第 ' + (index + 1) + ' / ' + targetIds.length + ' 张图片…' })
            return
          }
          const progress = Math.max(0, Math.min(100, Number(detail.progress) || 0))
          const overall = Math.round(((index + progress / 100) / targetIds.length) * 100)
          this.setData({ uploadProgress: overall, safetyState: 'checking', safetyText: '正在上传第 ' + (index + 1) + ' / ' + targetIds.length + ' 张图片：' + progress + '%' })
        })
        if (!currentCheck()) return
        const security = uploaded.contentSecurity || {}
        const state = security.status
        const passed = security.reviewStatus !== 'rejected' && (state === 'pass' || (api.MOCK_MODE && (!state || state === 'development_skip')))
        if (!passed) {
          const error = new Error('暂时无法处理，请稍后重试')
          error.code = state === 'rejected' ? 'CONTENT_SECURITY_REJECTED' : 'CONTENT_SECURITY_UNAVAILABLE'
          throw error
        }
        // Only processing state is needed by the page, including older servers.
        this.updateImage(id, Object.assign({}, uploaded, { contentSecurity: { status: state || 'development_skip' }, safetyState: 'pass' }))
      } catch (error) {
        if (!currentCheck()) return
        if (!this.data.images.some(item => item.id === id)) continue
        const message = error.code === 'CONTENT_SECURITY_REJECTED' ? '内容含违规信息，请更换后重试' : '暂时无法处理，请稍后重试'
        this.updateImage(id, { safetyState: 'error', safetyError: message })
        this.setData({ safetyState: 'error', safetyText: message })
      }
      this.setData({ uploadProgress: Math.round(((index + 1) / targetIds.length) * 100) })
    }
    const images = this.data.images
    const summary = safetySummary(images)
    this.setData(Object.assign({ checkingSafety: false, uploadProgress: 100 }, summary))
    if (summary.safetyState === 'error') wx.showToast({ title: summary.safetyText, icon: 'none', duration: 2400 })
  },
  updateImage(id, changes) {
    if (this._pageDisposed || !this.data.images.some(item => item.id === id)) return
    const images = this.data.images.map(item => item.id === id ? Object.assign({}, item, changes) : item)
    this.setData(Object.assign({ images }, safetySummary(images)))
  },
  retrySafety() {
    if (this.data.checkingSafety) return
    this.checkImages()
  },
  removeImage(event) {
    const id = event.currentTarget.dataset.id
    const image = this.data.images.find(item => item.id === id)
  wx.showModal({ title: '删除图片', content: '确定移除这张图片吗？', confirmColor: '#EF4444', success: res => { if (res.confirm && image && !this._pageDisposed) { analytics.track('file_remove', { toolType: 'image-to-pdf', fileType: image.type, fileSize: image.size }); const images = this.data.images.filter(item => item.id !== id); const summary = safetySummary(images); if (!images.length) { this._imageCheckGeneration = (this._imageCheckGeneration || 0) + 1; this._imagePickGeneration = (this._imagePickGeneration || 0) + 1 }; this.setData(Object.assign({ images, checkingSafety: images.length ? this.data.checkingSafety : false, choosingImages: images.length ? this.data.choosingImages : false, uploadProgress: images.length ? this.data.uploadProgress : -1 }, summary)) } } })
  },
  longSort(event) {
    const index = event.currentTarget.dataset.index
    wx.showActionSheet({ itemList: ['向前移动', '向后移动'], success: res => this.move(index, res.tapIndex === 0 ? -1 : 1) })
  },
  move(index, offset) {
    const target = index + offset
    if (target < 0 || target >= this.data.images.length) { wx.showToast({ title: '已经到边缘了', icon: 'none' }); return }
    const images = this.data.images.slice()
    const temp = images[index]; images[index] = images[target]; images[target] = temp
    this.setData({ images })
  },
  submit() {
    if (this.data.checkingSafety) { wx.showToast({ title: '请等待内容安全检测完成', icon: 'none' }); return }
    if (this.data.safetyState !== 'pass') { wx.showToast({ title: '请先完成图片安全检测', icon: 'none' }); return }
    submitTask(this, { toolKey: 'image-to-pdf', toolName: '图片转PDF', files: this.data.images, params: { imageCount: this.data.images.length } })
  }
})

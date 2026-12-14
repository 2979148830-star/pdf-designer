const createShareablePage = require('../../utils/share')
const api = require('../../utils/api')

createShareablePage({
  data: {
    loading: true,
    configured: false,
    statusText: '正在检查服务状态',
    checks: [
      { name: 'image', type: '图片处理', detail: '内容不符合要求时，不能继续处理。' },
      { name: 'text', type: '自定义文字', detail: '水印、页眉、页脚等文字检查通过后才能处理。' },
      { name: 'feedback', type: '意见反馈', detail: '仅提交问题描述，检查通过后保存。请勿填写个人信息。' }
    ]
  },
  onLoad() { this.loadStatus() },
  async loadStatus() {
    const generation = this._statusGeneration = (this._statusGeneration || 0) + 1
    this.setData({ loading: true, statusText: '正在检查服务状态' })
    try {
      const result = await api.getContentSecurityStatus()
      const configured = Boolean(result && result.configured && result.callbackConfigured)
      if (this._pageDisposed || generation !== this._statusGeneration) return
      this.setData({ configured, loading: false, statusText: configured ? '内容安全保护已启用' : '服务暂未就绪，请稍后重试' })
    } catch (error) {
      if (this._pageDisposed || generation !== this._statusGeneration) return
      this.setData({ configured: false, loading: false, statusText: '服务暂未就绪，请稍后重试' })
    }
  },
  openImageCheck() { wx.navigateTo({ url: '/pages/image-to-pdf/index' }) }
})

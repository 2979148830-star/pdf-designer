const createShareablePage = require('../../utils/share')
createShareablePage({
  handleError(event) {
    const message = String(event.detail && event.detail.message || '')
    if (!/扫描|OCR/.test(message)) return
    wx.showModal({ title: '可能是扫描文档', content: '该PDF没有可直接提取的文字层，是否转到 OCR 文字识别？', confirmText: '去文字识别', success: result => { if (result.confirm) wx.navigateTo({ url: '/pages/ocr-pdf/index' }) } })
  }
})

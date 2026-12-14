const createShareablePage = require('../../utils/share')

createShareablePage({
  data: { feedbackId: '' },
  onLoad(options) {
    let feedbackId = String((options && options.feedbackId) || '')
    try { feedbackId = decodeURIComponent(feedbackId) } catch (error) {}
    this.setData({ feedbackId: /^#[0-9]{8}[a-zA-Z0-9]{4,24}$/.test(feedbackId) ? feedbackId : '请返回反馈页查看' })
  },
  backToFeedback() {
    wx.navigateBack({ delta: 1, fail: () => wx.redirectTo({ url: '/pages/feedback/index' }) })
  }
})

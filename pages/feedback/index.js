const createShareablePage = require('../../utils/share')
const api = require('../../utils/api')
const analytics = require('../../utils/analytics')
const APP_CONFIG = require('../../config/app')

const FEEDBACK_TYPES = ['功能异常', '转换效果', '功能建议', '界面问题', '其他']

function feedbackId() {
  const date = new Date()
  const pad = value => String(value).padStart(2, '0')
  const day = date.getFullYear() + pad(date.getMonth() + 1) + pad(date.getDate())
  const key = 'pdf-toolbox-feedback-seq-' + day
  const sequence = Number(wx.getStorageSync(key) || 0) + 1
  wx.setStorageSync(key, sequence)
  return '#' + day + String(sequence).padStart(4, '0')
}

// Keep only the submission receipt on the device, including legacy records.
function receipt(record) {
  return {
    feedbackId: record.feedbackId, type: FEEDBACK_TYPES.includes(record.type) ? record.type : '其他',
    clientVersion: record.clientVersion, createdAt: record.createdAt, submitted: Boolean(record.submitted)
  }
}

createShareablePage({
  data: {
    types: FEEDBACK_TYPES, selectedType: FEEDBACK_TYPES[2], description: '',
    version: APP_CONFIG.VERSION, submitting: false, submittedId: '', submittedRemote: false
  },
  selectType() {
    wx.showActionSheet({ itemList: this.data.types, success: result => this.setData({ selectedType: this.data.types[result.tapIndex] }) })
  },
  onDescriptionInput(event) { this.setData({ description: event.detail.value }) },
  onLoad() {
    const records = wx.getStorageSync('pdf-toolbox-feedback')
    if (Array.isArray(records)) wx.setStorageSync('pdf-toolbox-feedback', records.filter(item => item && typeof item === 'object').slice(0, 20).map(receipt))
  },
  resetForm() { this.setData({ description: '', selectedType: FEEDBACK_TYPES[2], submittedId: '', submittedRemote: false }) },
  saveLocalRecord(record) {
    const records = wx.getStorageSync('pdf-toolbox-feedback') || []
    wx.setStorageSync('pdf-toolbox-feedback', [record].concat(Array.isArray(records) ? records : []).filter(item => item && typeof item === 'object').slice(0, 20).map(receipt))
  },
  async submit() {
    if (this.data.submitting) return
    const description = (this.data.description || '').trim()
    if (Array.from(description).length < 5 || Array.from(description).length > 2500) {
      wx.showToast({ title: '请填写5至2500字的问题描述', icon: 'none' })
      return
    }
    this.setData({ submitting: true })
    const form = Object.assign({}, this.data)
    try {
      const id = feedbackId()
      const payload = {
        feedbackId: id,
        type: form.selectedType,
        description,
        clientVersion: form.version
      }
      const result = await api.submitFeedback(payload)
      const finalId = result.feedbackId || id
      const localRecord = receipt(Object.assign({}, payload, { feedbackId: finalId, createdAt: Date.now(), submitted: !result.mock }))
      this.saveLocalRecord(localRecord)
      analytics.track('feedback_submit', { toolType: 'feedback', status: 'submitted' })
      if (this._pageDisposed) return
      this.setData({ description: '', submitting: false, submittedRemote: !result.mock })
      if (this._pageVisible === false) { this.setData({ submittedId: finalId }); return }
      wx.navigateTo({
        url: '/pages/feedback-success/index?feedbackId=' + encodeURIComponent(finalId),
        fail: () => { if (!this._pageDisposed) this.setData({ submittedId: finalId }) }
      })
    } catch (error) {
      if (this._pageDisposed) return
      this.setData({ submitting: false })
      if (this._pageVisible !== false) wx.showToast({ title: error.message || '反馈提交失败，请稍后重试', icon: 'none', duration: 2400 })
    }
  }
})

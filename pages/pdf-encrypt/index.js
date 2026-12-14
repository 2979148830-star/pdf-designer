const createShareablePage = require('../../utils/share')
// Page entry is declared in app.json and must remain in dependency-analysis builds.
const { choosePdf } = require('../../utils/file')
const { submitTask } = require('../../utils/workflow')
const analytics = require('../../utils/analytics')

createShareablePage({
  data: { file: null, password: '', confirmPassword: '', showPassword: false, passwordsMatch: false, validPassword: false, loading: false, confirming: false },
  async choose() {
    try {
      const files = await choosePdf(1)
      if (files[0].encrypted) {
        wx.showToast({ title: '该PDF已加密，请先解密', icon: 'none' })
        return
      }
      this.setData({ file: files[0] })
      analytics.track('file_select', { toolType: 'encrypt-pdf', fileType: files[0].type, fileSize: files[0].size })
    } catch (error) {}
  },
  remove() { this.setData({ file: null, password: '', confirmPassword: '', passwordsMatch: false, validPassword: false }) },
  changePassword(event) { this.setData({ password: event.detail.value }, () => this.updateValidity()) },
  changeConfirmPassword(event) { this.setData({ confirmPassword: event.detail.value }, () => this.updateValidity()) },
  togglePassword() { this.setData({ showPassword: !this.data.showPassword }) },
  updateValidity() {
    const passwordsMatch = Boolean(this.data.confirmPassword) && this.data.password === this.data.confirmPassword
    this.setData({ passwordsMatch, validPassword: this.data.password.length >= 4 && passwordsMatch })
  },
  submit() {
    if (!this.data.file || !this.data.validPassword || this.data.loading || this.data.confirming) return
    this.setData({ confirming: true })
    wx.showModal({
      title: '确认加密PDF',
      content: '请确认已经妥善保存密码。加密后打开 PDF 必须输入该密码。',
      success: async res => {
        if (!res.confirm) return
        const result = await submitTask(this, { toolKey: 'encrypt-pdf', toolName: 'PDF加密', files: [this.data.file], params: { password: this.data.password } })
        if (result) this.setData({ password: '', confirmPassword: '', passwordsMatch: false, validPassword: false })
      },
      complete: () => this.setData({ confirming: false })
    })
  }
})

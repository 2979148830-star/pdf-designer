const createShareablePage = require('../../utils/share')
// Page entry is declared in app.json and must remain in dependency-analysis builds.
const { choosePdf } = require('../../utils/file')
const { submitTask } = require('../../utils/workflow')
const analytics = require('../../utils/analytics')

createShareablePage({
  data: { file: null, password: '', showPassword: false, loading: false, confirming: false },
  async choose() {
    try {
      const files = await choosePdf(1)
      if (!files[0].encrypted) {
        wx.showToast({ title: '该PDF未设置打开密码', icon: 'none' })
        return
      }
      this.setData({ file: files[0] })
      analytics.track('file_select', { toolType: 'decrypt-pdf', fileType: files[0].type, fileSize: files[0].size })
    } catch (error) {}
  },
  remove() { this.setData({ file: null, password: '' }) },
  changePassword(event) { this.setData({ password: event.detail.value }) },
  togglePassword() { this.setData({ showPassword: !this.data.showPassword }) },
  submit() {
    if (!this.data.file || !this.data.password || this.data.loading || this.data.confirming) return
    this.setData({ confirming: true })
    wx.showModal({
      title: '确认解密PDF',
      content: '将生成一份不再需要密码即可打开的 PDF 副本，是否继续？',
      success: async res => {
        if (!res.confirm) return
        const result = await submitTask(this, { toolKey: 'decrypt-pdf', toolName: 'PDF解密', files: [this.data.file], params: { password: this.data.password } })
        if (result) this.setData({ password: '' })
      },
      complete: () => this.setData({ confirming: false })
    })
  }
})

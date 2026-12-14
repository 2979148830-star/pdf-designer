const createShareablePage = require('../../utils/share')
const { choosePdf } = require('../../utils/file')
const { submitTask } = require('../../utils/workflow')

createShareablePage({
  data: { file: null, currentPassword: '', newPassword: '', confirmPassword: '', showPassword: false, valid: false, loading: false, confirming: false },
  async choose() {
    try {
      const files = await choosePdf(1)
      if (!files[0].encrypted) { wx.showToast({ title: '请选择已加密PDF', icon: 'none' }); return }
      this.setData({ file: files[0] })
    } catch (error) {}
  },
  remove() { this.setData({ file: null, currentPassword: '', newPassword: '', confirmPassword: '', valid: false }) },
  input(event) {
    this.setData({ [event.currentTarget.dataset.field]: event.detail.value }, () => this.validate())
  },
  togglePassword() { this.setData({ showPassword: !this.data.showPassword }) },
  validate() {
    const valid = Boolean(this.data.currentPassword) && this.data.newPassword.length >= 4 && this.data.newPassword === this.data.confirmPassword
    this.setData({ valid })
  },
  submit() {
    if (!this.data.file || !this.data.valid || this.data.loading || this.data.confirming) return
    this.setData({ confirming: true })
    wx.showModal({ title: '确认修改密码', content: '请确认已经妥善保存新的密码。', success: async res => {
      if (!res.confirm) return
      const result = await submitTask(this, { toolKey: 'change-password', toolName: '修改PDF密码', files: [this.data.file], params: { currentPassword: this.data.currentPassword, newPassword: this.data.newPassword } })
      if (result) this.setData({ currentPassword: '', newPassword: '', confirmPassword: '', valid: false })
    }, complete: () => this.setData({ confirming: false }) })
  }
})

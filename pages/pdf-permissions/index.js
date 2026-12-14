const createShareablePage = require('../../utils/share')
const { choosePdf } = require('../../utils/file')
const { submitTask } = require('../../utils/workflow')

createShareablePage({
  data: { file: null, print: true, copy: true, edit: false, currentPassword: '', loading: false },
  onPdfSelected() { this.setData({ currentPassword: '' }) },
  async choose() { try { await choosePdf(1) } catch (error) {} },
  remove() { this.setData({ file: null, currentPassword: '' }) },
  toggle(event) { this.setData({ [event.currentTarget.dataset.field]: Boolean(event.detail.value) }) },
  inputPassword(event) { this.setData({ currentPassword: event.detail.value }) },
  async submit() {
    if (!this.data.file || this.data.loading) return
    if (this.data.file.encrypted && !this.data.currentPassword) { wx.showToast({ title: '请输入当前PDF密码', icon: 'none' }); return }
    await submitTask(this, { toolKey: 'pdf-permissions', toolName: 'PDF权限设置', files: [this.data.file], params: { print: this.data.print, copy: this.data.copy, edit: this.data.edit, currentPassword: this.data.currentPassword } })
  }
})

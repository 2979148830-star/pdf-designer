const createShareablePage = require('../../utils/share')
const { choosePdf } = require('../../utils/file')
const { submitTask } = require('../../utils/workflow')
createShareablePage({
  data: { file: null, count: '1', page: '1', position: 'after', loading: false },
  onPdfSelected() { this.setData({ page: '1' }) },
  async choose() { try { await choosePdf(1) } catch (error) {} },
  remove() { this.setData({ file: null }) },
  input(event) { this.setData({ [event.currentTarget.dataset.field]: event.detail.value }) },
  selectPosition() { wx.showActionSheet({ itemList: ['指定页之前', '指定页之后', '文档开头', '文档末尾'], success: result => this.setData({ position: ['before', 'after', 'start', 'end'][result.tapIndex] }) }) },
  async submit() {
    const count = Math.max(1, Math.min(20, Number(this.data.count) || 1))
    const page = Math.max(1, Math.min(Number(this.data.file && this.data.file.pageCount) || 1, Number(this.data.page) || 1))
    if (!this.data.file || this.data.loading) return
    await submitTask(this, { toolKey: 'insert-blank-pages', toolName: '插入空白页', files: [this.data.file], params: { count, page, position: this.data.position } })
  }
})

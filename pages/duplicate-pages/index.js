const createShareablePage = require('../../utils/share')
const { choosePdf } = require('../../utils/file')
const { submitTask } = require('../../utils/workflow')

function parsePages(value, total) { return String(value || '').split(/[,，\s]+/).map(Number).filter(page => page >= 1 && page <= total).filter((page, index, list) => list.indexOf(page) === index).sort((a, b) => a - b) }

createShareablePage({
  data: { file: null, pages: '', count: '1', position: 'after', loading: false },
  onPdfSelected() { this.setData({ pages: '' }) },
  async choose() { try { await choosePdf(1) } catch (error) {} },
  remove() { this.setData({ file: null, pages: '' }) },
  input(event) { this.setData({ [event.currentTarget.dataset.field]: event.detail.value }) },
  selectPosition() { wx.showActionSheet({ itemList: ['插入到原页面之前', '插入到原页面之后'], success: result => this.setData({ position: result.tapIndex ? 'after' : 'before' }) }) },
  async submit() {
    if (!this.data.file || this.data.loading) return
    const pages = parsePages(this.data.pages, Number(this.data.file.pageCount || 1))
    if (!pages.length) { wx.showToast({ title: '请输入要复制的页码', icon: 'none' }); return }
    await submitTask(this, { toolKey: 'duplicate-pages', toolName: '复制页面', files: [this.data.file], params: { pages, count: Math.max(1, Math.min(10, Number(this.data.count) || 1)), position: this.data.position } })
  }
})

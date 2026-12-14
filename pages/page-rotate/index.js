const createShareablePage = require('../../utils/share')
const { choosePdf } = require('../../utils/file')
const { submitTask } = require('../../utils/workflow')
const analytics = require('../../utils/analytics')
const { mergePages } = require('../../utils/pdf-selection')

createShareablePage({
  data: { file: null, pages: [], activePage: 1, scope: 'current', loading: false },
  onPdfMetadata(file) { this.setData({ pages: mergePages(file, this.data.pages, { rotation: 0 }) }) },
  async choose() { try { const files = await choosePdf(1); const file = files[0]; analytics.track('file_select', { toolType: 'page-rotate', fileType: file.type, fileSize: file.size }) } catch (error) {} },
  remove() { wx.showModal({ title: '移除文件', content: '确定移除当前 PDF 吗？', success: res => { if (res.confirm) { analytics.track('file_remove', { toolType: 'page-rotate', fileType: this.data.file.type, fileSize: this.data.file.size }); this.setData({ file: null, pages: [] }) } } }) },
  selectPage(event) { this.setData({ activePage: event.detail.number }) },
  setScope(event) { this.setData({ scope: event.currentTarget.dataset.scope }) },
  rotate(event) {
    const angle = Number(event.currentTarget.dataset.angle)
    const pages = this.data.pages.map(page => {
      if (this.data.scope === 'all' || page.number === this.data.activePage) return Object.assign({}, page, { rotation: (page.rotation + angle + 360) % 360 })
      return page
    })
    this.setData({ pages })
  },
  submit() { submitTask(this, { toolKey: 'page-rotate', toolName: '页面旋转', files: [this.data.file], params: { rotations: this.data.pages.map(item => ({ page: item.number, rotation: item.rotation })) } }) }
})

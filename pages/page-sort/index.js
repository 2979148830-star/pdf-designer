const createShareablePage = require('../../utils/share')
const { choosePdf } = require('../../utils/file')
const { submitTask } = require('../../utils/workflow')
const analytics = require('../../utils/analytics')
const { mergePages } = require('../../utils/pdf-selection')

function makePages(file) { return file.pages && file.pages.length ? file.pages.map(page => Object.assign({}, page, { label: page.number })) : Array.from({ length: file.pageCount || 1 }, (_, index) => ({ number: index + 1, label: index + 1 })) }
function resultText(pages) { return pages.map(item => item.number).join('-') }

createShareablePage({
  data: { file: null, pages: [], originalPages: [], resultText: '', loading: false },
  onPdfMetadata(file) { const pages = mergePages(file, this.data.pages, number => ({ label: number })); this.setData({ pages, originalPages: makePages(file), resultText: resultText(pages) }) },
  async choose() { try { const files = await choosePdf(1); const file = files[0]; analytics.track('file_select', { toolType: 'page-sort', fileType: file.type, fileSize: file.size }) } catch (error) {} },
  remove() { wx.showModal({ title: '移除文件', content: '确定移除当前 PDF 吗？', success: res => { if (res.confirm) { analytics.track('file_remove', { toolType: 'page-sort', fileType: this.data.file.type, fileSize: this.data.file.size }); this.setData({ file: null, pages: [], originalPages: [], resultText: '' }) } } }) },
  longSort(event) {
    const index = this.data.pages.findIndex(item => item.number === event.detail.number)
    wx.showActionSheet({ itemList: ['向前移动一页', '向后移动一页', '移到最前', '移到最后'], success: res => { if (res.tapIndex === 0) this.move(index, index - 1); if (res.tapIndex === 1) this.move(index, index + 1); if (res.tapIndex === 2) this.move(index, 0); if (res.tapIndex === 3) this.move(index, this.data.pages.length - 1) } })
  },
  move(from, to) {
    if (to < 0 || to >= this.data.pages.length || from === to) return
    const pages = this.data.pages.slice(); const moved = pages.splice(from, 1)[0]; pages.splice(to, 0, moved); this.setData({ pages, resultText: resultText(pages) })
  },
  quickSort() {
    wx.showActionSheet({ itemList: ['倒序排列', '奇数页在前', '偶数页在前'], success: res => { let pages = this.data.pages.slice(); if (res.tapIndex === 0) pages.reverse(); if (res.tapIndex === 1) pages.sort((a, b) => (a.number % 2) - (b.number % 2) || a.number - b.number); if (res.tapIndex === 2) pages.sort((a, b) => (b.number % 2) - (a.number % 2) || a.number - b.number); this.setData({ pages, resultText: resultText(pages) }) } })
  },
  reset() { const pages = this.data.originalPages.map(item => Object.assign({}, item)); this.setData({ pages, resultText: resultText(pages) }); wx.showToast({ title: '已重置', icon: 'success' }) },
  submit() { submitTask(this, { toolKey: 'page-sort', toolName: '调整页面顺序', files: [this.data.file], params: { order: this.data.pages.map(item => item.number) } }) }
})

const createShareablePage = require('../../utils/share')
const { choosePdf } = require('../../utils/file')
const { submitTask } = require('../../utils/workflow')
const analytics = require('../../utils/analytics')
const { mergePages } = require('../../utils/pdf-selection')

function buildSections(total, splitPoints) {
  const sorted = splitPoints.slice().sort((a, b) => a - b)
  const ranges = []; let start = 1
  sorted.forEach(point => { ranges.push({ label: '第' + start + '-' + point + '页' }); start = point + 1 })
  ranges.push({ label: '第' + start + '-' + total + '页' })
  return ranges
}

createShareablePage({
  data: { file: null, pages: [], totalPages: 0, splitPoints: [], sections: [], loading: false },
  onPdfMetadata(file) {
    const totalPages = file.pageCount
    const splitPoints = this.data.splitPoints.filter(number => number < totalPages)
    const pages = mergePages(file, this.data.pages).map(page => Object.assign({}, page, { splitAfter: splitPoints.includes(page.number) }))
    this.setData({ totalPages, pages, splitPoints, sections: buildSections(totalPages, splitPoints) })
  },
  async choose() {
    try { const files = await choosePdf(1); const file = files[0]; analytics.track('file_select', { toolType: 'pdf-split', fileType: file.type, fileSize: file.size }) } catch (error) {}
  },
  remove() { wx.showModal({ title: '移除文件', content: '确定移除当前 PDF 吗？', success: res => { if (res.confirm) { analytics.track('file_remove', { toolType: 'pdf-split', fileType: this.data.file.type, fileSize: this.data.file.size }); this.setData({ file: null, pages: [], splitPoints: [], sections: [] }) } } }) },
  toggleSplit(event) {
    const number = event.detail.number
    if (number >= this.data.totalPages) { wx.showToast({ title: '最后一页后无需分割', icon: 'none' }); return }
    const splitPoints = this.data.splitPoints.indexOf(number) > -1 ? this.data.splitPoints.filter(item => item !== number) : this.data.splitPoints.concat(number)
    const pages = this.data.pages.map(page => Object.assign({}, page, { splitAfter: splitPoints.indexOf(page.number) > -1 }))
    this.setData({ splitPoints, pages, sections: buildSections(this.data.totalPages, splitPoints) })
  },
  clearSplits() { this.setData({ splitPoints: [], pages: this.data.pages.map(page => Object.assign({}, page, { splitAfter: false })), sections: buildSections(this.data.totalPages, []) }) },
  submit() { submitTask(this, { toolKey: 'pdf-split', toolName: 'PDF拆分', files: [this.data.file], params: { splitPoints: this.data.splitPoints } }) }
})

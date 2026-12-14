const createShareablePage = require('../../utils/share')
const { choosePdf } = require('../../utils/file')
const { submitTask } = require('../../utils/workflow')
const analytics = require('../../utils/analytics')

function buildCells(rows, cols, mode) {
  const total = rows * cols
  const cells = Array.from({ length: total }, (_, index) => ({ number: index + 1 }))
  if (mode === 'reverse') {
    const result = []
    for (let row = 0; row < rows; row += 1) result.push.apply(result, cells.slice(row * cols, (row + 1) * cols).reverse())
    return result
  }
  return cells
}

createShareablePage({
  data: { file: null, totalPages: 0, rows: 2, cols: 2, order: 'z', zCells: buildCells(2, 2, 'z'), reverseCells: buildCells(2, 2, 'reverse'), outputPages: 0, loading: false },
  onPdfMetadata(file) { this.setData({ totalPages: file.pageCount }, () => this.recalculate()) },
  async choose() { try { const files = await choosePdf(1); const file = files[0]; analytics.track('file_select', { toolType: 'page-split', fileType: file.type, fileSize: file.size }) } catch (error) {} },
  remove() { wx.showModal({ title: '移除文件', content: '确定移除当前 PDF 吗？', success: res => { if (res.confirm) { analytics.track('file_remove', { toolType: 'page-split', fileType: this.data.file.type, fileSize: this.data.file.size }); this.setData({ file: null }) } } }) },
  step(event) {
    const field = event.currentTarget.dataset.field
    const delta = Number(event.currentTarget.dataset.delta)
    const value = Math.max(1, Math.min(4, this.data[field] + delta))
    const data = {}; data[field] = value; this.setData(data, () => this.recalculate())
  },
  setOrder(event) { this.setData({ order: event.currentTarget.dataset.order }, () => this.recalculate()) },
  recalculate() { this.setData({ zCells: buildCells(this.data.rows, this.data.cols, 'z'), reverseCells: buildCells(this.data.rows, this.data.cols, 'reverse'), outputPages: this.data.totalPages * this.data.rows * this.data.cols }) },
  submit() { submitTask(this, { toolKey: 'page-split', toolName: '页面切分', files: [this.data.file], params: { rows: this.data.rows, cols: this.data.cols, order: this.data.order } }) }
})

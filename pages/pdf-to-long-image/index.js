const createShareablePage = require('../../utils/share')
const { choosePdf } = require('../../utils/file')
const { submitTask } = require('../../utils/workflow')

function parsePages(value, total) {
  const pages = []
  String(value || '').split(/[,，\s]+/).filter(Boolean).forEach(token => {
    const parts = token.split(/[-~至]/).map(Number)
    const start = Math.max(1, Math.min(total, parts[0]))
    const end = Math.max(start, Math.min(total, parts[1] || start))
    for (let page = start; page <= end; page += 1) if (!pages.includes(page)) pages.push(page)
  })
  return pages.sort((a, b) => a - b)
}

createShareablePage({
  data: { file: null, range: '', quality: 'standard', loading: false },
  onPdfSelected() { this.setData({ range: '' }) },
  async choose() { try { await choosePdf(1) } catch (error) {} },
  remove() { this.setData({ file: null, range: '' }) },
  inputRange(event) { this.setData({ range: event.detail.value }) },
  selectQuality(event) { this.setData({ quality: event.currentTarget.dataset.value }) },
  async submit() {
    if (!this.data.file || this.data.loading) return
    const total = Number(this.data.file.pageCount || 1)
    const pages = this.data.range ? parsePages(this.data.range, total) : []
    if (this.data.range && !pages.length) { wx.showToast({ title: '请输入有效的页码范围', icon: 'none' }); return }
    await submitTask(this, { toolKey: 'pdf-to-long-image', toolName: 'PDF转长图', files: [this.data.file], params: { pages, quality: this.data.quality } })
  }
})

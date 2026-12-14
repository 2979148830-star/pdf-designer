const createShareablePage = require('../../utils/share')
const { choosePdf } = require('../../utils/file')
const { submitTask } = require('../../utils/workflow')
const analytics = require('../../utils/analytics')
const { mergePages } = require('../../utils/pdf-selection')

function scopeText(scope) {
  return scope === 'current' ? '当前页' : (scope === 'selected' ? '指定页面' : '全部页面')
}

createShareablePage({
  data: { file: null, pages: [], activePage: 1, previewPage: null, previewLoaded: false, scope: 'all', scopeLabel: '全部页面', selectedPages: [1], cropStarted: false, cropWidth: 360, cropHeight: 440, cropX: 30, cropY: 30, loading: false, confirming: false },
  onPdfSelected() { this.setData({ selectedPages: [1], scope: 'all', scopeLabel: '全部页面', previewLoaded: false }) },
  previewReady(event) {
    const page = this.data.previewPage
    const source = page && (page.thumbnailPath || page.thumbnailUrl)
    if (event.detail.source === source) this.setData({ previewLoaded: Boolean(event.detail.ready) })
  },
  onPdfMetadata(file) {
    const selectedPages = this.data.selectedPages.filter(number => number <= file.pageCount)
    const pages = mergePages(file, this.data.pages).map(page => Object.assign({}, page, { selected: selectedPages.includes(page.number) }))
    const activePage = Math.min(this.data.activePage, file.pageCount)
    this.setData({ pages, selectedPages, activePage, previewPage: pages.find(page => page.number === activePage) || null })
  },
  async choose() {
    try {
      const files = await choosePdf(1)
      const file = files[0]
      analytics.track('file_select', { toolType: 'page-crop', fileType: file.type, fileSize: file.size })
    } catch (error) {}
  },
  remove() { wx.showModal({ title: '移除文件', content: '确定移除当前 PDF 吗？', success: res => { if (res.confirm) { analytics.track('file_remove', { toolType: 'page-crop', fileType: this.data.file.type, fileSize: this.data.file.size }); this.setData({ file: null, pages: [], previewPage: null, selectedPages: [], cropStarted: false }) } } }) },
  selectPage(event) {
    const page = event.detail || {}
    const number = Number(page.number)
    if (!number) return
    let selectedPages = this.data.selectedPages.slice()
    if (this.data.scope === 'selected') {
      const index = selectedPages.indexOf(number)
      if (index > -1) {
        if (selectedPages.length === 1) { wx.showToast({ title: '至少选择1个页面', icon: 'none' }); return }
        selectedPages.splice(index, 1)
      } else {
        selectedPages.push(number)
        selectedPages.sort((a, b) => a - b)
      }
    }
    const pages = this.data.pages.map(item => Object.assign({}, item, { selected: selectedPages.indexOf(item.number) > -1 }))
    this.setData({ activePage: number, previewPage: pages.find(item => item.number === number) || pages[0], pages, selectedPages, previewLoaded: number === this.data.activePage ? this.data.previewLoaded : false })
  },
  setScope(event) {
    const scope = event.currentTarget.dataset.scope
    const selectedPages = scope === 'selected' && !this.data.selectedPages.length ? [this.data.activePage] : this.data.selectedPages
    const pages = this.data.pages.map(item => Object.assign({}, item, { selected: selectedPages.indexOf(item.number) > -1 }))
    this.setData({ scope, scopeLabel: scopeText(scope), selectedPages, pages })
  },
  startCrop() { if (!this.data.file || this.data.file.preparing || this.data.file.prepareError || !this.data.previewLoaded) return; this.setData({ cropStarted: true }); wx.showToast({ title: '裁剪框已激活', icon: 'none' }) },
  moveCrop(event) { this.setData({ cropX: event.detail.x, cropY: event.detail.y }) },
  resizeWidth(event) { this.setData({ cropWidth: event.detail.value }) },
  resizeHeight(event) { this.setData({ cropHeight: event.detail.value }) },
  readCropRect() {
    return new Promise(resolve => {
      const query = this.createSelectorQuery()
      query.select('.mock-page').boundingClientRect()
      query.select('.crop-frame').boundingClientRect()
      query.exec(result => {
        const page = result[0]
        const crop = result[1]
        if (!page || !crop) { resolve({ x: 0, y: 0, width: 1, height: 1, scope: this.data.scope, page: this.data.activePage, pages: this.data.selectedPages }); return }
        const left = Math.max(page.left, crop.left)
        const top = Math.max(page.top, crop.top)
        const right = Math.min(page.right, crop.right)
        const bottom = Math.min(page.bottom, crop.bottom)
        resolve({
          x: Math.max(0, (left - page.left) / page.width),
          y: Math.max(0, (top - page.top) / page.height),
          width: Math.max(0.01, (right - left) / page.width),
          height: Math.max(0.01, (bottom - top) / page.height),
          scope: this.data.scope,
          page: this.data.activePage,
          pages: this.data.selectedPages
        })
      })
    })
  },
  confirmSubmit() {
    if (!this.data.file || !this.data.previewLoaded || !this.data.cropStarted || this.data.loading || this.data.confirming) return
    this.setData({ confirming: true })
    if (this.data.scope === 'selected' && !this.data.selectedPages.length) {
      this.setData({ confirming: false })
      wx.showToast({ title: '请至少选择1个页面', icon: 'none' })
      return
    }
    wx.showModal({
      title: '确认裁剪',
      content: '当前裁剪区域将应用到' + this.data.scopeLabel + '，是否提交？',
      success: async res => {
        if (!res.confirm) {
          this.setData({ confirming: false })
          return
        }
        if (res.confirm) {
          const params = await this.readCropRect()
          this.setData({ confirming: false })
          submitTask(this, { toolKey: 'page-crop', toolName: '页面裁剪', files: [this.data.file], params })
        }
      },
      fail: () => this.setData({ confirming: false })
    })
  }
})

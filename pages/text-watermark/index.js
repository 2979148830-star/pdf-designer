const createShareablePage = require('../../utils/share')
const { choosePdf } = require('../../utils/file')
const { submitTask } = require('../../utils/workflow')
const analytics = require('../../utils/analytics')
const unprocessed = require('../../utils/unprocessed')
const { mergePages } = require('../../utils/pdf-selection')

const MAX_WATERMARKS = 6
const POSITION_ORDER = ['top-left', 'top-center', 'top-right', 'middle-left', 'center', 'middle-right', 'bottom-left', 'bottom-center', 'bottom-right']

let watermarkSequence = 0

function makeWatermark(offset) {
  watermarkSequence += 1
  return {
    id: 'watermark-' + Date.now() + '-' + watermarkSequence,
    text: '',
    fontSize: 42,
    opacity: 35,
    transparency: 65,
    rotation: -30,
    color: '#6B7280',
    position: POSITION_ORDER[offset % POSITION_ORDER.length]
  }
}

function countWatermarks(watermarks) {
  return watermarks.filter(item => item && item.text && item.text.trim()).length
}

function pageRatio(page) {
  const width = Number(page && page.width)
  const height = Number(page && page.height)
  return width > 0 && height > 0 ? Math.max(55, Math.min(220, height / width * 100)) : 141.4
}

function positionStyle(position, ratioPercent) {
  const aspect = Math.max(0.55, Number(ratioPercent || 141.4) / 100)
  const horizontal = (aspect < 1 ? aspect * 4 : 4).toFixed(2) + '%'
  const vertical = (aspect < 1 ? 4 : 4 / aspect).toFixed(2) + '%'
  const horizontalRule = position.indexOf('left') > -1 ? 'left:' + horizontal + ';' : position.indexOf('right') > -1 ? 'right:' + horizontal + ';' : 'left:50%;'
  const verticalRule = position.indexOf('top') > -1 ? 'top:' + vertical + ';' : position.indexOf('bottom') > -1 ? 'bottom:' + vertical + ';' : 'top:50%;'
  return verticalRule + horizontalRule
}

function withPreviewStyles(watermarks, ratioPercent) {
  return watermarks.map(item => {
    const storedTransparency = Number(item.transparency)
    const storedOpacity = Number(item.opacity)
    const transparency = Math.max(0, Math.min(100, Number.isFinite(storedTransparency) ? storedTransparency : 100 - (Number.isFinite(storedOpacity) ? storedOpacity : 35)))
    return Object.assign({}, item, {
      transparency,
      opacity: 100 - transparency,
      previewStyle: positionStyle(item.position, ratioPercent)
    })
  })
}

createShareablePage({
  data: {
    file: null,
    pages: [],
    activePage: 1,
    previewPage: null,
    previewRatio: 141.4,
    watermarks: [makeWatermark(0)],
    activeWatermarkIndex: 0,
    activeWatermark: null,
    maxWatermarks: MAX_WATERMARKS,
    watermarkCount: 0,
    hasText: false,
    loading: false,
    confirming: false,
    colors: [
      { value: '#6B7280', label: '灰色' },
      { value: '#EF4444', label: '红色' },
      { value: '#3B82F6', label: '蓝色' },
      { value: '#7B3FF2', label: '紫色' }
    ],
    positions: [
      { key: 'top-left', label: '左上' }, { key: 'top-center', label: '上中' }, { key: 'top-right', label: '右上' },
      { key: 'middle-left', label: '左中' }, { key: 'center', label: '居中' }, { key: 'middle-right', label: '右中' },
      { key: 'bottom-left', label: '左下' }, { key: 'bottom-center', label: '下中' }, { key: 'bottom-right', label: '右下' }
    ]
  },
  onLoad() {
    const watermarks = withPreviewStyles(this.data.watermarks, this.data.previewRatio)
    this.setData({ watermarks, activeWatermark: watermarks[0], watermarkCount: countWatermarks(watermarks) })
  },
  onPdfSelected(file, previous) { if (previous) unprocessed.removeByFiles([previous]) },
  onPdfMetadata(file) {
    const pages = mergePages(file, this.data.pages)
    const activePage = Math.min(this.data.activePage, file.pageCount)
    const previewPage = pages.find(page => page.number === activePage) || pages[0]
    const ratio = pageRatio(previewPage)
    const watermarks = withPreviewStyles(this.data.watermarks, ratio)
    this.setData({ pages, activePage, previewPage, previewRatio: ratio, watermarks, activeWatermark: watermarks[this.data.activeWatermarkIndex] || watermarks[0] })
  },
  async choosePdfFile() {
    try {
      const files = await choosePdf(1)
      const file = files[0]
      analytics.track('file_select', { toolType: 'text-watermark', fileType: file.type, fileSize: file.size })
    } catch (error) {}
  },
  removePdf() {
    wx.showModal({
      title: '移除PDF',
      content: '确定移除当前 PDF 吗？',
      success: res => {
        if (!res.confirm) return
        analytics.track('file_remove', { toolType: 'text-watermark', fileType: this.data.file.type, fileSize: this.data.file.size })
        unprocessed.removeByFiles([this.data.file])
        this.setData({ file: null, pages: [], activePage: 1, previewPage: null, previewRatio: 141.4 })
      }
    })
  },
  setPreviewPage(number) {
    const total = this.data.pages.length || 1
    const pageNumber = Math.max(1, Math.min(total, Number(number) || 1))
    const previewPage = this.data.pages.find(page => page.number === pageNumber) || this.data.pages[pageNumber - 1] || null
    const ratio = pageRatio(previewPage)
    const watermarks = withPreviewStyles(this.data.watermarks, ratio)
    this.setData({ activePage: pageNumber, previewPage, previewRatio: ratio, watermarks, activeWatermark: watermarks[this.data.activeWatermarkIndex] })
  },
  previousPreviewPage() { this.setPreviewPage(this.data.activePage - 1) },
  nextPreviewPage() { this.setPreviewPage(this.data.activePage + 1) },
  inputPreviewPage(event) { this.setPreviewPage(event.detail.value) },
  selectWatermark(event) {
    const index = Number(event.currentTarget.dataset.index)
    const activeWatermark = this.data.watermarks[index]
    if (activeWatermark) this.setData({ activeWatermarkIndex: index, activeWatermark })
  },
  addWatermark() {
    if (this.data.watermarks.length >= MAX_WATERMARKS) {
      wx.showToast({ title: '最多添加' + MAX_WATERMARKS + '条水印', icon: 'none' })
      return
    }
    const watermarks = withPreviewStyles(this.data.watermarks.concat(makeWatermark(this.data.watermarks.length)), this.data.previewRatio)
    const activeWatermarkIndex = watermarks.length - 1
    this.setData({ watermarks, activeWatermarkIndex, activeWatermark: watermarks[activeWatermarkIndex], watermarkCount: countWatermarks(watermarks) })
  },
  removeWatermark(event) {
    const index = Number(event.currentTarget.dataset.index)
    if (!this.data.watermarks[index]) return
    let watermarks = this.data.watermarks.filter((item, itemIndex) => itemIndex !== index)
    if (!watermarks.length) watermarks = [makeWatermark(0)]
    watermarks = withPreviewStyles(watermarks, this.data.previewRatio)
    const activeWatermarkIndex = Math.min(index, watermarks.length - 1)
    this.setData({ watermarks, activeWatermarkIndex, activeWatermark: watermarks[activeWatermarkIndex], hasText: countWatermarks(watermarks) > 0, watermarkCount: countWatermarks(watermarks) })
  },
  updateWatermark(index, changes) {
    const item = this.data.watermarks[index]
    if (!item) return
    const watermarks = withPreviewStyles(this.data.watermarks.map((watermark, watermarkIndex) => watermarkIndex === index ? Object.assign({}, watermark, changes) : watermark), this.data.previewRatio)
    this.setData({ watermarks, activeWatermarkIndex: index, activeWatermark: watermarks[index], hasText: countWatermarks(watermarks) > 0, watermarkCount: countWatermarks(watermarks) })
  },
  changeText(event) {
    this.updateWatermark(Number(event.currentTarget.dataset.index), { text: event.detail.value })
  },
  changeFontSize(event) { this.updateWatermark(this.data.activeWatermarkIndex, { fontSize: Number(event.detail.value) }) },
  changeTransparency(event) {
    const transparency = Number(event.detail.value)
    this.updateWatermark(this.data.activeWatermarkIndex, { transparency, opacity: 100 - transparency })
  },
  changeRotation(event) { this.updateWatermark(this.data.activeWatermarkIndex, { rotation: Number(event.detail.value) }) },
  selectColor(event) { this.updateWatermark(this.data.activeWatermarkIndex, { color: event.currentTarget.dataset.color }) },
  selectPosition(event) { this.updateWatermark(this.data.activeWatermarkIndex, { position: event.currentTarget.dataset.position }) },
  submit() {
    const watermarks = this.data.watermarks.filter(item => item.text.trim()).map(item => ({
      text: item.text.trim(),
      fontSize: item.fontSize,
      opacity: item.opacity,
      rotation: item.rotation,
      color: item.color,
      position: item.position
    }))
    if (!this.data.file || !watermarks.length || this.data.loading || this.data.confirming) return
    this.setData({ confirming: true })
    wx.showModal({
      title: '确认添加文字水印',
      content: '共' + watermarks.length + '条文字水印将应用到全部页面，是否提交？',
      success: res => {
        if (!res.confirm) return
        submitTask(this, {
          toolKey: 'text-watermark',
          toolName: '文字水印',
          files: [this.data.file],
          params: {
            watermarks,
            applyAll: true
          }
        })
      },
      complete: () => this.setData({ confirming: false })
    })
  }
})

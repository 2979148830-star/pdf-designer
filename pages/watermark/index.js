const createShareablePage = require('../../utils/share')
const { choosePdf, chooseImages } = require('../../utils/file')
const { submitTask } = require('../../utils/workflow')
const analytics = require('../../utils/analytics')
const unprocessed = require('../../utils/unprocessed')

function pageRatio(page) {
  const width = Number(page && page.width)
  const height = Number(page && page.height)
  return width > 0 && height > 0 ? Math.max(55, Math.min(220, height / width * 100)) : 141.4
}

function rotatedAspect(aspect, rotation) {
  const radians = Math.abs(Number(rotation) || 0) * Math.PI / 180
  const cosine = Math.abs(Math.cos(radians))
  const sine = Math.abs(Math.sin(radians))
  return (sine + aspect * cosine) / Math.max(0.01, cosine + aspect * sine)
}

function watermarkHeight(size, aspect, rotation, ratioPercent) {
  const pageAspect = Math.max(0.55, Number(ratioPercent || 141.4) / 100)
  return Math.min(80, Number(size || 34) * rotatedAspect(aspect || 0.75, rotation) / pageAspect)
}

function positionStyle(position, ratioPercent) {
  const aspect = Math.max(0.55, Number(ratioPercent || 141.4) / 100)
  const horizontal = (aspect < 1 ? aspect * 4 : 4).toFixed(2) + '%'
  const vertical = (aspect < 1 ? 4 : 4 / aspect).toFixed(2) + '%'
  const horizontalRule = position.indexOf('left') > -1 ? 'left:' + horizontal + ';' : position.indexOf('right') > -1 ? 'right:' + horizontal + ';' : 'left:50%;'
  const verticalRule = position.indexOf('top') > -1 ? 'top:' + vertical + ';' : position.indexOf('bottom') > -1 ? 'bottom:' + vertical + ';' : 'top:50%;'
  return verticalRule + horizontalRule
}

createShareablePage({
  data: {
    file: null, watermark: null, previewRatio: 141.4, watermarkAspect: 0.75, watermarkPreviewHeight: 22, previewPositionStyle: 'top:50%;left:50%;', size: 34, opacity: 55, transparency: 45, rotation: 0, position: 'center', loading: false, confirming: false,
    positions: [
      { key: 'top-left', label: '左上' }, { key: 'top-center', label: '上中' }, { key: 'top-right', label: '右上' },
      { key: 'middle-left', label: '左中' }, { key: 'center', label: '居中' }, { key: 'middle-right', label: '右中' },
      { key: 'bottom-left', label: '左下' }, { key: 'bottom-center', label: '下中' }, { key: 'bottom-right', label: '右下' }
    ]
  },
  onPdfSelected(file, previous) { if (previous) unprocessed.removeByFiles([previous]) },
  onPdfMetadata(file) { const ratio = pageRatio(file.pages && file.pages[0]); this.setData({ previewRatio: ratio, previewPositionStyle: positionStyle(this.data.position, ratio), watermarkPreviewHeight: watermarkHeight(this.data.size, this.data.watermarkAspect, this.data.rotation, ratio) }) },
  async choosePdfFile() { try { const files = await choosePdf(1); const file = files[0]; analytics.track('file_select', { toolType: 'watermark', fileType: file.type, fileSize: file.size }) } catch (error) {} },
  async chooseWatermark() {
    const generation = this._watermarkGeneration = (this._watermarkGeneration || 0) + 1
    try {
      const files = await chooseImages(1)
      if (this._pageDisposed || generation !== this._watermarkGeneration || !files[0]) return
      const watermark = files[0]
      const apply = (aspect, metadataPending) => {
        if (this._pageDisposed || generation !== this._watermarkGeneration) return
        this.setData({ watermark: Object.assign({}, watermark, { metadataPending }), watermarkAspect: aspect, watermarkPreviewHeight: watermarkHeight(this.data.size, aspect, this.data.rotation, this.data.previewRatio), previewPositionStyle: positionStyle(this.data.position, this.data.previewRatio) })
      }
      apply(0.75, true)
      if (typeof wx.getImageInfo === 'function' && watermark.path) {
        wx.getImageInfo({ src: watermark.path, success: info => apply(Number(info.height) / Math.max(1, Number(info.width)), false), fail: () => apply(0.75, false) })
      } else apply(0.75, false)
      analytics.track('file_select', { toolType: 'watermark', fileType: watermark.type, fileSize: watermark.size })
    } catch (error) {}
  },
  removePdf() { wx.showModal({ title: '移除PDF', content: '确定移除当前 PDF 吗？', success: res => { if (res.confirm) { analytics.track('file_remove', { toolType: 'watermark', fileType: this.data.file.type, fileSize: this.data.file.size }); unprocessed.removeByFiles([this.data.file]); this.setData({ file: null, previewRatio: 141.4, previewPositionStyle: positionStyle(this.data.position, 141.4), watermarkPreviewHeight: watermarkHeight(this.data.size, this.data.watermarkAspect, this.data.rotation, 141.4) }) } } }) },
  removeWatermark() { wx.showModal({ title: '移除水印', content: '确定移除水印图片吗？', success: res => { if (res.confirm && this.data.watermark) { this._watermarkGeneration = (this._watermarkGeneration || 0) + 1; analytics.track('file_remove', { toolType: 'watermark', fileType: this.data.watermark.type, fileSize: this.data.watermark.size }); this.setData({ watermark: null }) } } }) },
  changeSize(event) { const size = Number(event.detail.value); this.setData({ size, watermarkPreviewHeight: watermarkHeight(size, this.data.watermarkAspect, this.data.rotation, this.data.previewRatio) }) },
  changeTransparency(event) { const transparency = Number(event.detail.value); this.setData({ transparency, opacity: 100 - transparency }) },
  changeRotation(event) { const rotation = Number(event.detail.value); this.setData({ rotation, watermarkPreviewHeight: watermarkHeight(this.data.size, this.data.watermarkAspect, rotation, this.data.previewRatio) }) },
  selectPosition(event) { const position = event.currentTarget.dataset.position; this.setData({ position, previewPositionStyle: positionStyle(position, this.data.previewRatio) }) },
  submit() {
    if (!this.data.file || !this.data.watermark || this.data.watermark.metadataPending || this.data.loading || this.data.confirming) return
    this.setData({ confirming: true })
    wx.showModal({
      title: '确认添加水印',
      content: '水印将应用到全部页面，是否提交？',
      success: res => {
        if (res.confirm) submitTask(this, { toolKey: 'watermark', toolName: '图片水印', files: [this.data.file, this.data.watermark], params: { size: this.data.size, opacity: this.data.opacity, rotation: this.data.rotation, position: this.data.position, applyAll: true } })
      },
      complete: () => this.setData({ confirming: false })
    })
  }
})

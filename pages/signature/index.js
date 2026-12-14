const createShareablePage = require('../../utils/share')
// Page entry is declared in app.json and must remain in dependency-analysis builds.
const { choosePdf, chooseImages } = require('../../utils/file')
const { submitTask } = require('../../utils/workflow')
const analytics = require('../../utils/analytics')

const MAX_SIGNATURES = 6
const DEFAULT_SIGNATURE_WIDTH = 180
const MIN_SIGNATURE_WIDTH = 40
let signatureSequence = 0

function imageInfo(path) {
  return new Promise((resolve, reject) => wx.getImageInfo({ src: path, success: resolve, fail: reject }))
}

function displayedHeight(width, aspect) {
  return Math.max(12, Math.round(width * aspect))
}

function rotationScale(width, height, rotation) {
  const aspect = height / Math.max(1, width)
  const radians = Math.abs(rotation || 0) * Math.PI / 180
  const cosine = Math.abs(Math.cos(radians))
  const sine = Math.abs(Math.sin(radians))
  const rotatedWidth = cosine + aspect * sine
  const rotatedHeight = sine + aspect * cosine
  return Math.max(0.08, Math.min(1, 1 / Math.max(0.001, rotatedWidth), aspect / Math.max(0.001, rotatedHeight)))
}

function makeSignature(file, info, offset) {
  const aspect = Math.max(0.18, Math.min(1.2, info.height / Math.max(1, info.width)))
  const width = DEFAULT_SIGNATURE_WIDTH
  const height = displayedHeight(width, aspect)
  signatureSequence += 1
  return Object.assign({}, file, {
    id: 'signature-' + Date.now() + '-' + signatureSequence,
    aspect,
    width,
    height,
    x: 56 + (offset % 4) * 18,
    y: 230 + (offset % 4) * 20,
    rotation: 0,
    previewScale: rotationScale(width, height, 0)
  })
}

createShareablePage({
  data: {
    file: null,
    signatures: [],
    activeSignatureIndex: -1,
    activeSignature: null,
    activePage: 1,
    previewUrl: '',
    scope: 'current',
    loading: false,
    confirming: false,
    signaturePicking: false,
    maxSignatures: MAX_SIGNATURES,
    minSignatureWidth: MIN_SIGNATURE_WIDTH
  },
  onPdfSelected() { this._signatureGeneration = (this._signatureGeneration || 0) + 1; this.setData({ signaturePicking: false }) },
  onPdfMetadata(file) { if (!file.encrypted) this.setData({ previewUrl: this.pagePreview(file, this.data.activePage) }) },
  async choosePdfFile() {
    try {
      const files = await choosePdf(1)
      if (files[0].encrypted) { wx.showToast({ title: '暂不支持受密码保护的PDF', icon: 'none' }); return }
      analytics.track('file_select', { toolType: 'signature', fileType: files[0].type, fileSize: files[0].size })
    } catch (error) {}
  },
  async chooseSignature() {
    if (!this.data.file || this.data.file.prepareError || this.data.signaturePicking || this.data.loading) return
    const generation = this._signatureGeneration || 0
    const remaining = MAX_SIGNATURES - this.data.signatures.length
    if (remaining <= 0) {
      wx.showToast({ title: '最多添加' + MAX_SIGNATURES + '张签名图片', icon: 'none' })
      return
    }
    this.setData({ signaturePicking: true })
    try {
      const files = await chooseImages(remaining)
      if (this._pageDisposed || generation !== (this._signatureGeneration || 0)) return
      const additions = files.map((file, index) => Object.assign(makeSignature(file, { width: 1, height: 0.35 }, this.data.signatures.length + index), { metadataPending: true }))
      const signatures = this.data.signatures.concat(additions)
      const activeSignatureIndex = signatures.length - 1
      this.setData({ signatures, activeSignatureIndex, activeSignature: signatures[activeSignatureIndex] })
      files.forEach(file => analytics.track('file_select', { toolType: 'signature', fileType: file.type, fileSize: file.size }))
      await Promise.all(additions.map(async addition => {
        try {
          const info = await imageInfo(addition.path)
          if (this._pageDisposed || generation !== (this._signatureGeneration || 0)) return
          const index = this.data.signatures.findIndex(item => item.id === addition.id)
          if (index < 0) return
          const aspect = Math.max(0.18, Math.min(1.2, info.height / Math.max(1, info.width)))
          this.updateSignature(index, { aspect, height: displayedHeight(this.data.signatures[index].width, aspect), metadataPending: false })
        } catch (error) {
          if (this._pageDisposed || generation !== (this._signatureGeneration || 0)) return
          const index = this.data.signatures.findIndex(item => item.id === addition.id)
          if (index < 0) return
          this.removeSignature({ currentTarget: { dataset: { index } } })
          wx.showToast({ title: '签名图片读取失败，请重新选择', icon: 'none' })
        }
      }))
    } catch (error) {} finally {
      if (!this._pageDisposed && generation === (this._signatureGeneration || 0)) this.setData({ signaturePicking: false })
    }
  },
  pagePreview(file, page) {
    const item = file && file.pages && file.pages[page - 1]
    return item ? (item.thumbnailPath || item.thumbnailUrl || '') : ''
  },
  removePdf() { this._signatureGeneration = (this._signatureGeneration || 0) + 1; this.setData({ file: null, signatures: [], activeSignatureIndex: -1, activeSignature: null, activePage: 1, previewUrl: '', signaturePicking: false }) },
  selectSignature(event) {
    const activeSignatureIndex = Number(event.currentTarget.dataset.index)
    const activeSignature = this.data.signatures[activeSignatureIndex]
    if (activeSignature) this.setData({ activeSignatureIndex, activeSignature })
  },
  removeSignature(event) {
    const index = Number(event.currentTarget.dataset.index)
    const signatures = this.data.signatures.filter((item, itemIndex) => itemIndex !== index)
    const activeSignatureIndex = signatures.length ? Math.min(index, signatures.length - 1) : -1
    this.setData({ signatures, activeSignatureIndex, activeSignature: activeSignatureIndex >= 0 ? signatures[activeSignatureIndex] : null })
  },
  updateSignature(index, changes) {
    if (index < 0 || !this.data.signatures[index]) return
    const signatures = this.data.signatures.map((item, itemIndex) => {
      if (itemIndex !== index) return item
      const updated = Object.assign({}, item, changes)
      updated.previewScale = rotationScale(updated.width, updated.height, updated.rotation)
      return updated
    })
    this.setData({ signatures, activeSignatureIndex: index, activeSignature: signatures[index] })
  },
  moveSignature(event) {
    if (!event.detail.source) return
    this.updateSignature(Number(event.currentTarget.dataset.index), { x: event.detail.x, y: event.detail.y })
  },
  changeSize(event) {
    const index = this.data.activeSignatureIndex
    const item = this.data.signatures[index]
    if (!item) return
    const width = Number(event.detail.value)
    this.updateSignature(index, { width, height: displayedHeight(width, item.aspect) })
  },
  changeRotation(event) {
    this.updateSignature(this.data.activeSignatureIndex, { rotation: Number(event.detail.value) })
  },
  rotateSignature(event) {
    const item = this.data.signatures[this.data.activeSignatureIndex]
    if (!item) return
    let rotation = item.rotation + Number(event.currentTarget.dataset.step)
    if (rotation > 180) rotation -= 360
    if (rotation < -180) rotation += 360
    this.updateSignature(this.data.activeSignatureIndex, { rotation })
  },
  resetRotation() {
    this.updateSignature(this.data.activeSignatureIndex, { rotation: 0 })
  },
  setScope(event) { this.setData({ scope: event.currentTarget.dataset.scope }) },
  changePage(event) {
    const activePage = Math.max(1, Math.min(this.data.file.pageCount || 1, this.data.activePage + Number(event.currentTarget.dataset.step)))
    this.setData({ activePage, previewUrl: this.pagePreview(this.data.file, activePage) })
  },
  readSignatureRects() {
    return new Promise(resolve => {
      const query = this.createSelectorQuery()
      query.select('.signature-canvas').boundingClientRect()
      query.selectAll('.signature-layer').boundingClientRect()
      query.exec(result => {
        const page = result[0]
        const layers = result[1] || []
        if (!page || !layers.length) {
          resolve(this.data.signatures.map((item, index) => ({ fileIndex: index, x: 0.5, y: 0.72, width: 0.2, height: 0.08, rotation: item.rotation })))
          return
        }
        resolve(this.data.signatures.map((item, index) => {
          const layer = layers[index]
          if (!layer) return { fileIndex: index, x: 0.5, y: 0.72, width: 0.2, height: 0.08, rotation: item.rotation }
          return {
            fileIndex: index,
            x: Math.max(0, Math.min(0.995, (layer.left - page.left) / page.width)),
            y: Math.max(0, Math.min(0.995, (layer.top - page.top) / page.height)),
            width: Math.max(0.015, Math.min(0.8, layer.width / page.width)),
            height: Math.max(0.008, Math.min(0.6, layer.height / page.height)),
            rotation: item.rotation
          }
        }))
      })
    })
  },
  submit() {
    if (!this.data.file || !this.data.signatures.length || this.data.signaturePicking || this.data.signatures.some(item => item.metadataPending) || this.data.loading || this.data.confirming) return
    this.setData({ confirming: true })
    wx.showModal({
      title: '确认添加手写签名',
      content: (this.data.scope === 'all' ? '全部页面' : '第 ' + this.data.activePage + ' 页') + '将添加 ' + this.data.signatures.length + ' 个签名，请确认位置、大小和角度。',
      success: async res => {
        if (!res.confirm) return
        const signatures = await this.readSignatureRects()
        const pages = this.data.scope === 'all' ? Array.from({ length: this.data.file.pageCount || 1 }, (_, index) => index + 1) : [this.data.activePage]
        submitTask(this, {
          toolKey: 'signature',
          toolName: '手写签名',
          files: [this.data.file].concat(this.data.signatures),
          params: { signatures, pages }
        })
      },
      complete: () => this.setData({ confirming: false })
    })
  }
})

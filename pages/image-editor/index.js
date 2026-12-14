const createShareablePage = require('../../utils/share')
const { IMAGE_TOOLS } = require('../../utils/image-tools')
const { chooseImages, chooseDocument } = require('../../utils/file')
const { submitTask } = require('../../utils/workflow')
const unprocessed = require('../../utils/unprocessed')
const clamp = (value, min, max) => Math.max(min, Math.min(max, value))
const MASK_TOOLS = ['image-remove-watermark', 'image-erase', 'image-redact', 'image-restore']
const CROP_TOOLS = ['image-crop', 'image-id-photo', 'image-scan']
const COLORS = ['#ffffff', '#222222', '#438edb', '#d93e43', '#ffd166', '#6c63ff']
const INIT_CROP = { x: 0, y: 0, width: 1, height: 1 }
function imageInfo(path) {
  return new Promise((resolve, reject) => wx.getImageInfo({ src: path, success(info) {
    if (/^(left|right)/.test(info.orientation || '')) [info.width, info.height] = [info.height, info.width]
    resolve(info)
  }, fail: reject }))
}
function fieldsFor(tool, params) {
  return tool.fields.map(field => Object.assign({}, field, { value: params[field.key], selectedIndex: field.values ? Math.max(0, field.values.indexOf(params[field.key])) : 0 }))
}
createShareablePage({
  data: {
    tool: null, fields: [], params: {}, files: [], activeIndex: 0, activeFile: null,
    picking: false, loading: false, uploadProgress: -1, uploadStage: '', watermarkFile: null,
    stageWidth: 654, stageHeight: 450, previewStyle: '', overlayStyle: '', colors: COLORS,
    maskTool: false, cropTool: false, markTool: false, editMode: 'box', brushSize: 4,
    crop: INIT_CROP, cropStyle: '', regionFields: [], regions: [], regionViews: [], strokes: [], paintViews: [], error: ''
  },
  onLoad(options) {
    const pending = options.unprocessedId && unprocessed.get(options.unprocessedId)
    const tool = IMAGE_TOOLS.find(item => item.key === (options.tool || (pending && pending.toolKey)))
    if (!tool) { this.setData({ error: '工具不存在，请返回图片页重新选择' }); return }
    const params = tool.fields.reduce((values, field) => Object.assign(values, { [field.key]: field.value }), {})
    const maskTool = MASK_TOOLS.includes(tool.key)
    this.setData({ tool, params, fields: fieldsFor(tool, params), maskTool, cropTool: CROP_TOOLS.includes(tool.key),
      markTool: ['image-watermark', 'image-text'].includes(tool.key), editMode: tool.key === 'image-erase' || tool.key === 'image-restore' ? 'brush' : 'box',
      crop: maskTool ? { x: .25, y: .25, width: .25, height: .25 } : Object.assign({}, INIT_CROP) })
    this.syncPreview()
  },
  onUnload() { this.disposed = true },
  onPageScroll() { this.stageRect = null },
  async restoreUnprocessed(record) {
    if (!this.data.tool || this.data.files.length) return
    const state = record.resumeState || {}
    const sourceFiles = state.files || [Object.assign({}, record.file, { id: record.id })]
    const params = Object.assign({}, this.data.params, state.params || {})
    this.setData({ files: sourceFiles.map(file => Object.assign({}, file, { metadataPending: true })), picking: true,
      activeIndex: 0, params, fields: fieldsFor(this.data.tool, params), watermarkFile: state.watermarkFile || null }, () => {
      this.setActive()
      this.setData({ crop: state.crop || this.data.crop, regions: state.regions || [], strokes: state.strokes || [] }, () => { this.syncPreview(); this.drawPaint() })
    })
    try {
      const restored = await Promise.allSettled(sourceFiles.map(async source => {
        const info = await imageInfo(source.path)
        if (info.width * info.height > 25000000) throw new Error('单张图片不能超过2500万像素')
        if (!this.disposed) this.setData({ files: this.data.files.map(file => file.path === source.path ? Object.assign({}, file, { width: info.width, height: info.height, metadataPending: false }) : file) }, () => this.refreshActiveSize())
      }))
      if (restored.some(result => result.status === 'rejected')) throw new Error('部分图片读取失败')
    } catch (error) {
      if (!this.disposed) this.setData({ files: this.data.files.filter(file => !file.metadataPending), error: '本地图片已失效或尺寸超限，请重新选择图片' }, () => this.refreshActiveSize())
    } finally {
      if (!this.disposed) this.setData({ picking: false })
    }
  },
  async pickFiles(event) {
    if (!this.data.tool || this.data.picking || this.data.loading) return
    const forMark = event.currentTarget.dataset.mark === 'true'
    const chat = event.currentTarget.dataset.source === 'chat'
    const limit = forMark || !this.data.tool.batch ? 1 : Math.min(9, 20 - this.data.files.length)
    if (limit <= 0) { wx.showToast({ title: '最多添加20张图片', icon: 'none' }); return }
    this.setData({ picking: true, error: '' })
    try {
      const selected = chat ? await chooseDocument({ count: limit, extensions: ['jpg', 'jpeg', 'png', 'webp'] }) : await chooseImages(limit, { original: true })
      if (this.disposed) return
      if (selected.some(file => file.size > 10 * 1024 * 1024)) throw new Error('单张图片不能超过10MB')
      const additions = selected.map(file => Object.assign({}, file, { id: Date.now() + '-' + Math.random().toString(36).slice(2, 8), metadataPending: true }))
      const previousWatermark = this.data.watermarkFile
      if (forMark) this.setData({ watermarkFile: additions[0] }, () => this.syncPreview())
      else {
        const files = this.data.tool.batch ? this.data.files.concat(additions) : additions.slice(0, 1)
        this.setData({ files, activeIndex: this.data.tool.batch ? this.data.activeIndex : 0 }, () => this.setActive())
      }
      // Local previews are already visible. Validate dimensions in parallel and update only surviving items.
      await Promise.all(additions.map(async file => {
        try {
          const info = await imageInfo(file.path)
          if (info.width * info.height > 25000000) throw new Error('单张图片不能超过2500万像素')
          if (this.disposed) return
          const changes = { width: info.width, height: info.height, metadataPending: false }
          if (forMark) {
            if (this.data.watermarkFile && this.data.watermarkFile.id === file.id) this.setData({ watermarkFile: Object.assign({}, file, changes) }, () => this.syncPreview())
          } else {
            this.setData({ files: this.data.files.map(item => item.id === file.id ? Object.assign({}, item, changes) : item) }, () => this.refreshActiveSize())
          }
        } catch (error) {
          if (this.disposed) return
          if (forMark) this.setData({ watermarkFile: previousWatermark }, () => this.syncPreview())
          else {
            const files = this.data.files.filter(item => item.id !== file.id)
            this.setData({ files, activeIndex: Math.min(this.data.activeIndex, Math.max(0, files.length - 1)) }, () => this.refreshActiveSize())
          }
          this.setData({ error: file.name + '：' + (error.message || '图片读取失败，请重新选择') })
        }
      }))
    } catch (error) {
      if (!/cancel|取消/i.test(String(error.errMsg || error.message || ''))) wx.showToast({ title: error.message || '图片读取失败，请重试', icon: 'none' })
    } finally {
      if (!this.disposed) this.setData({ picking: false })
    }
  },
  setActive() {
    const file = this.data.files[this.data.activeIndex] || null
    if (!file) { this.setData({ activeFile: null }); return }
    const ratio = file.width > 0 && file.height > 0 ? file.height / file.width : 1
    const stageWidth = Math.min(654, 640 / ratio)
    this.setData({ activeFile: file, stageWidth, stageHeight: stageWidth * ratio, regions: [], regionViews: [], strokes: [], paintViews: [],
      crop: this.data.maskTool ? { x: .25, y: .25, width: .25, height: .25 } : Object.assign({}, INIT_CROP) }, () => this.syncPreview())
  },
  refreshActiveSize() {
    const file = this.data.files[this.data.activeIndex] || null
    if (!file) { this.setData({ activeFile: null }); return }
    const ratio = file.width > 0 && file.height > 0 ? file.height / file.width : 1
    const stageWidth = Math.min(654, 640 / ratio)
    this.setData({ activeFile: file, stageWidth, stageHeight: stageWidth * ratio }, () => this.syncPreview())
  },
  selectFile(event) { if (!this.data.loading) this.setData({ activeIndex: Number(event.currentTarget.dataset.index) }, () => this.setActive()) },
  removeFile(event) {
    if (this.data.loading) return
    const activeId = this.data.activeFile && this.data.activeFile.id
    const files = this.data.files.filter((file, index) => index !== Number(event.currentTarget.dataset.index))
    const retainedIndex = files.findIndex(file => file.id === activeId)
    this.setData({ files, activeIndex: retainedIndex >= 0 ? retainedIndex : Math.min(this.data.activeIndex, Math.max(0, files.length - 1)) }, () => retainedIndex >= 0 ? this.refreshActiveSize() : this.setActive())
  },
  moveFile(event) {
    if (this.data.loading) return
    const from = Number(event.currentTarget.dataset.index), to = from + Number(event.currentTarget.dataset.delta)
    const files = this.data.files.slice()
    if (to < 0 || to >= files.length) return
    const active = files[this.data.activeIndex]
    const moved = files.splice(from, 1)[0]
    files.splice(to, 0, moved)
    this.setData({ files, activeIndex: files.indexOf(active) })
  },
  changeField(event) {
    if (this.data.loading) return
    const field = this.data.fields.find(item => item.key === event.currentTarget.dataset.key)
    if (!field) return
    let value = event.detail.value
    if (field.type === 'select') value = field.values[Number(value)]
    if (field.type === 'slider' || field.type === 'number') value = Number(value)
    const params = Object.assign({}, this.data.params, { [field.key]: value })
    this.setData({ params, fields: fieldsFor(this.data.tool, params) }, () => this.syncPreview())
  },
  chooseColor(event) {
    if (this.data.loading) return
    const params = Object.assign({}, this.data.params, { [event.currentTarget.dataset.key]: event.currentTarget.dataset.color })
    this.setData({ params, fields: fieldsFor(this.data.tool, params) }, () => this.syncPreview())
  },
  syncPreview() {
    if (!this.data.tool) return
    const { params, tool, crop } = this.data
    const key = tool.key
    const regionFields = [['x', '左边距'], ['y', '上边距'], ['width', '宽度'], ['height', '高度']].map(([key, label]) => ({ key, label, value: Math.round(crop[key] * 100) }))
    const cropStyle = `left:${crop.x * 100}%;top:${crop.y * 100}%;width:${crop.width * 100}%;height:${crop.height * 100}%;`
    let previewStyle = ''
    if (key === 'image-filter') previewStyle = `filter:brightness(${params.brightness / 100}) contrast(${params.contrast / 100}) saturate(${params.saturation / 100}) ${params.filter === 'gray' ? 'grayscale(1)' : params.filter === 'sepia' ? 'sepia(.7)' : ''};`
    if (key === 'image-rotate') previewStyle = `transform:rotate(${params.angle}deg) scale(${params.flipX ? -1 : 1},${params.flipY ? -1 : 1});`
    const left = params.position === 'center' ? '50%' : /left$/.test(params.position || '') ? '3%' : '97%'
    const top = params.position === 'center' ? '50%' : /^top/.test(params.position || '') ? '3%' : '97%'
    const tx = left === '50%' ? '-50%' : left === '97%' ? '-100%' : '0'
    const ty = top === '50%' ? '-50%' : top === '97%' ? '-100%' : '0'
    const overlayStyle = `left:${left};top:${top};color:${/^#[\da-f]{6}$/i.test(params.color || '') ? params.color : '#fff'};font-size:${this.data.stageWidth * Number(params.fontSize || 5) / 100}rpx;opacity:${Number(params.opacity) / 100};transform:translate(${tx},${ty}) rotate(${Number(params.angle) || 0}deg);`
    this.setData({ regionFields, cropStyle, previewStyle, overlayStyle, regionViews: this.data.regions.map((region, index) => ({ index, style: `left:${region.x * 100}%;top:${region.y * 100}%;width:${region.width * 100}%;height:${region.height * 100}%;` })) }, () => this.measureStage())
  },
  measureStage() {
    if (this.disposed || !this.data.activeFile) return
    wx.createSelectorQuery().in(this).select('#image-stage').boundingClientRect(rect => { this.stageRect = rect }).exec()
  },
  changeRegion(event) {
    if (this.data.loading) return
    const key = event.currentTarget.dataset.key
    const crop = Object.assign({}, this.data.crop, { [key]: Number(event.detail.value) / 100 })
    crop.width = clamp(crop.width, .01, 1)
    crop.height = clamp(crop.height, .01, 1)
    if (key === 'x') crop.width = Math.min(crop.width, 1 - crop.x)
    else crop.x = Math.min(crop.x, 1 - crop.width)
    if (key === 'y') crop.height = Math.min(crop.height, 1 - crop.y)
    else crop.y = Math.min(crop.y, 1 - crop.height)
    this.setData({ crop }, () => this.syncPreview())
  },
  setRatio(event) {
    if (!this.data.activeFile || this.data.activeFile.metadataPending || this.data.loading) return
    const ratio = Number(event.currentTarget.dataset.ratio)
    if (!ratio) { this.setData({ crop: Object.assign({}, INIT_CROP) }, () => this.syncPreview()); return }
    const imageRatio = this.data.activeFile.width / this.data.activeFile.height
    let width = 1, height = imageRatio / ratio
    if (height > 1) { height = 1; width = ratio / imageRatio }
    this.setData({ crop: { x: (1 - width) / 2, y: (1 - height) / 2, width, height } }, () => this.syncPreview())
  },
  setMode(event) { if (!this.data.loading) this.setData({ editMode: event.currentTarget.dataset.mode }) },
  changeBrush(event) { this.setData({ brushSize: Number(event.detail.value) }) },
  point(touch) {
    const rect = this.stageRect
    if (!rect || !touch) return null
    return { x: clamp((touch.clientX - rect.left) / rect.width, 0, 1), y: clamp((touch.clientY - rect.top) / rect.height, 0, 1) }
  },
  touchStart(event) {
    if (this.data.loading || !this.data.activeFile || this.data.activeFile.metadataPending || !(this.data.maskTool || this.data.cropTool)) return
    // Rectangles are refreshed here because scrolling can invalidate cached positions.
    const touch = event.touches[0]
    wx.createSelectorQuery().in(this).select('#image-stage').boundingClientRect(rect => {
      if (this.disposed || !this.touchHeld) return
      this.stageRect = rect
      const point = this.point(touch)
      if (!point) return
      this.touchOrigin = point
      if (this.data.editMode === 'brush' && this.data.maskTool) {
        const count = this.data.strokes.reduce((total, stroke) => total + stroke.points.length, 0)
        if (this.data.strokes.length >= 50 || count >= 1800) { this.touchOrigin = null; wx.showToast({ title: '笔画过多，请撤销部分笔画', icon: 'none' }); return }
        const strokes = this.data.strokes.concat([{ size: this.data.brushSize / 100, points: [point] }])
        this.setData({ strokes }, () => this.drawPaint())
      }
    }).exec()
    this.touchHeld = true
  },
  touchMove(event) {
    if (this.data.loading || !this.touchOrigin) return
    const point = this.point(event.touches[0])
    if (!point) return
    if (this.data.editMode === 'brush' && this.data.maskTool) {
      const strokes = this.data.strokes.slice()
      const stroke = strokes[strokes.length - 1]
      if (!stroke || stroke.points.length >= 250 || strokes.reduce((total, item) => total + item.points.length, 0) >= 2000) return
      const previous = stroke.points[stroke.points.length - 1]
      if (Math.hypot(point.x - previous.x, point.y - previous.y) < .003) return
      strokes[strokes.length - 1] = Object.assign({}, stroke, { points: stroke.points.concat([point]) })
      this.setData({ strokes }, () => this.drawPaint())
    } else {
      const origin = this.touchOrigin
      const crop = { x: Math.min(origin.x, point.x), y: Math.min(origin.y, point.y), width: Math.max(.01, Math.abs(point.x - origin.x)), height: Math.max(.01, Math.abs(point.y - origin.y)) }
      crop.x = Math.min(crop.x, 1 - crop.width); crop.y = Math.min(crop.y, 1 - crop.height)
      this.setData({ crop }, () => this.syncPreview())
    }
  },
  touchEnd() { this.touchOrigin = null; this.touchHeld = false },
  drawPaint() {
    const views = []
    const width = this.data.stageWidth, height = this.data.stageHeight
    this.data.strokes.forEach(stroke => stroke.points.forEach((point, index) => {
      const previous = index ? stroke.points[index - 1] : point
      const dx = (point.x - previous.x) * width, dy = (point.y - previous.y) * height
      const thickness = stroke.size * width
      views.push({ id: views.length, style: `left:${previous.x * 100}%;top:${previous.y * 100}%;width:${Math.hypot(dx, dy) + thickness}rpx;height:${thickness}rpx;transform:translate(${-thickness / 2}rpx,${-thickness / 2}rpx) rotate(${Math.atan2(dy, dx) * 180 / Math.PI}deg);` })
    }))
    this.setData({ paintViews: views })
  },
  addRegion() {
    if (this.data.regions.length >= 20 || this.data.loading) return
    this.setData({ regions: this.data.regions.concat([Object.assign({}, this.data.crop)]) }, () => this.syncPreview())
  },
  undoMask() {
    if (this.data.loading) return
    if (this.data.editMode === 'brush') this.setData({ strokes: this.data.strokes.slice(0, -1) }, () => this.drawPaint())
    else this.setData({ regions: this.data.regions.slice(0, -1) }, () => this.syncPreview())
  },
  clearMask() { if (!this.data.loading) this.setData({ regions: [], regionViews: [], strokes: [], paintViews: [] }) },
  async submit() {
    const { tool, files, params, watermarkFile } = this.data
    if (!tool || !files.length || this.data.loading || this.data.picking) return
    const prepared = Object.assign({}, params)
    for (const field of tool.fields) {
      const value = prepared[field.key]
      if (field.type === 'number' && (!Number.isFinite(value) || value < field.min || value > field.max)) { wx.showToast({ title: field.label + '超出范围', icon: 'none' }); return }
      if ((field.key === 'color' || field.key === 'background') && field.type === 'text' && !/^#[\da-f]{6}$/i.test(value)) { wx.showToast({ title: '颜色请使用 #RRGGBB 格式', icon: 'none' }); return }
    }
    if (tool.key === 'image-stitch' && files.length < 2) { wx.showToast({ title: '请至少添加两张图片', icon: 'none' }); return }
    if (this.data.markTool && params.watermarkType !== 'image' && !String(params.text || '').trim()) { wx.showToast({ title: '请输入文字内容', icon: 'none' }); return }
    if (tool.key === 'image-rotate' && !params.angle && !params.flipX && !params.flipY) { wx.showToast({ title: '请设置旋转角度或翻转方式', icon: 'none' }); return }
    let inputs = files.slice()
    if (tool.key === 'image-watermark' && params.watermarkType === 'image') {
      if (!watermarkFile) { wx.showToast({ title: '请添加水印图片', icon: 'none' }); return }
      inputs.push(watermarkFile)
    }
    if (this.data.cropTool) prepared.crop = this.data.crop
    if (this.data.maskTool) {
      prepared.regions = this.data.regions
      prepared.strokes = this.data.strokes
      if (['image-remove-watermark', 'image-erase', 'image-redact'].includes(tool.key) && !prepared.regions.length && !prepared.strokes.length) {
        wx.showToast({ title: '框选后请点击“加入选区”，或涂抹图片', icon: 'none' }); return
      }
    }
    const route = tool.path
    const readyFiles = files.slice()
    let readyWatermark = watermarkFile
    await submitTask(this, { toolKey: tool.key, toolName: tool.name, files: inputs, params: prepared, resumeRoute: route,
      onFileReady: (uploaded, index) => {
        if (index < readyFiles.length) readyFiles[index] = uploaded
        else readyWatermark = uploaded
        const resumeState = { files: readyFiles.slice(), watermarkFile: readyWatermark, params: prepared,
          crop: this.data.crop, regions: this.data.regions, strokes: this.data.strokes }
        // Update all entries so reopening any source restores the entire batch.
        readyFiles.forEach(file => { if (file.fileId) unprocessed.add(file, { toolKey: tool.key, toolName: tool.name, resumeRoute: route, resumeState }) })
        if (readyWatermark && readyWatermark.fileId) unprocessed.add(readyWatermark, { toolKey: tool.key, toolName: tool.name, resumeRoute: route, resumeState })
        if (!this.disposed) this.setData({ files: readyFiles.slice(), watermarkFile: readyWatermark })
      }
    })
    if (!this.disposed) this.measureStage()
  },
  openImages() { wx.switchTab({ url: '/pages/images/index' }) }
})

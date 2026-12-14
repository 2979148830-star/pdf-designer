const { TOOL_GROUPS } = require('./constants')
const unprocessed = require('./unprocessed')
const appearance = require('./appearance')
const pdfSelection = require('./pdf-selection')
const { preparationError } = require('./pdf-validation')

const HOME_PATH = '/pages/home/index'
const SHARE_IMAGE = '/assets/images/app-icon.png'
const PRIVATE_ROUTES = ['pages/files/index', 'pages/profile/index', 'pages/help/index', 'pages/help-list/index', 'pages/help-detail/index', 'pages/feedback/index', 'pages/feedback-success/index', 'pages/result/index', 'pages/task-detail/index']
const ROUTE_TITLES = TOOL_GROUPS.reduce((titles, group) => {
  group.tools.forEach(tool => { titles[tool.path.replace(/^\//, '')] = tool.name })
  return titles
}, {})

function isPrivateRoute(route) {
  return PRIVATE_ROUTES.indexOf(route) > -1
}

function shareTitle(page) {
  if (page.route === 'pages/images/index') return '图片处理｜压缩、抠图、修复与更多工具'
  if (page.route === 'pages/image-editor/index' && page.data.tool) return page.data.tool.name + '｜万能PDF工具箱'
  const toolName = ROUTE_TITLES[page.route]
  return toolName ? toolName + '｜万能PDF工具箱' : '万能PDF工具箱｜便捷处理PDF与办公文件'
}

function sharePath(page) {
  if (page.route === 'pages/image-editor/index' && page.data.tool) return '/pages/image-editor/index?tool=' + page.data.tool.key
  if (!page.route || isPrivateRoute(page.route)) return HOME_PATH + '?from=share'
  return '/' + page.route + '?from=share'
}

function pageItems(file) {
  if (file && Array.isArray(file.pages) && file.pages.length) return file.pages.map(page => Object.assign({}, page, { rotation: Number(page.rotation) || 0, splitAfter: Boolean(page.splitAfter), selected: false }))
  const total = Math.max(1, Number(file && file.pageCount) || 1)
  return Array.from({ length: total }, (_, index) => ({ number: index + 1, rotation: 0, splitAfter: false, selected: false }))
}

function restorePendingFile(page) {
  const pending = unprocessed.pendingForCurrentRoute()
  if (!pending || !pending.file || !page.data) return false
  if (typeof page.restoreUnprocessed === 'function') {
    page.restoreUnprocessed(pending)
    unprocessed.consumePending()
    return true
  }
  const data = {}
  pending.file = Object.assign({}, pending.file, { prepareError: preparationError(page.route, pending.file) || pending.file.prepareError || '' })
  const has = key => Object.prototype.hasOwnProperty.call(page.data, key)
  const pages = pageItems(pending.file)
  if (has('file')) data.file = pending.file
  if (has('files')) data.files = [Object.assign({}, pending.file, { id: pending.file.id || pending.id })]
  if (has('pages')) data.pages = pages
  if (has('originalPages')) data.originalPages = pages.map(item => Object.assign({}, item))
  if (has('totalPages')) data.totalPages = pages.length
  if (has('previewPage')) data.previewPage = pages[0] || null
  if (has('previewRatio')) {
    const width = Number(pages[0] && pages[0].width)
    const height = Number(pages[0] && pages[0].height)
    data.previewRatio = width > 0 && height > 0 ? Math.max(55, Math.min(220, height / width * 100)) : 141.4
  }
  if (has('selectedPages')) data.selectedPages = [1]
  if (has('outputPages')) data.outputPages = pages.length * Math.max(1, Number(page.data.rows) || 1) * Math.max(1, Number(page.data.cols) || 1)
  if (has('activePage')) data.activePage = 1
  if (has('resultText')) data.resultText = pages.map(item => item.number).join('-')
  if (has('splitPoints')) data.splitPoints = []
  if (has('sections')) data.sections = [{ label: '第1-' + pages.length + '页' }]
  if (!Object.keys(data).length) return false
  page.setData(data)
  if (typeof page.onPdfMetadata === 'function' && pending.file.type === 'pdf') page.onPdfMetadata(pending.file)
  unprocessed.consumePending()
  return true
}

function createShareablePage(options) {
  const pageOptions = Object.assign({}, options)
  if (typeof pageOptions.submit === 'function') {
    const submit = pageOptions.submit
    pageOptions.submit = function () {
      if (pdfSelection.blocked(this)) {
        wx.showToast({ title: this.data.pdfPreparing ? '文件正在后台准备，请稍候' : '请移除失败文件后重新选择', icon: 'none' })
        return
      }
      return submit.apply(this, arguments)
    }
  }
  const originalOnLoad = pageOptions.onLoad
  const originalOnShow = pageOptions.onShow
  const originalOnHide = pageOptions.onHide
  const originalOnUnload = pageOptions.onUnload

  pageOptions.onLoad = function () {
    this._pageDisposed = false
    this._pageVisible = true
    appearance.applyToPage(this)
    const query = arguments[0] || {}
    if (query.unprocessedId) unprocessed.setPending(query.unprocessedId)
    if (isPrivateRoute(this.route) && query.shareLanding === '1') {
      wx.reLaunch({ url: HOME_PATH })
      return
    }
    if (typeof wx.showShareMenu === 'function') {
      wx.showShareMenu({
        menus: ['shareAppMessage', 'shareTimeline'],
        fail() {}
      })
    }
    const result = originalOnLoad ? originalOnLoad.apply(this, arguments) : undefined
    restorePendingFile(this)
    return result
  }

  pageOptions.onShow = function () {
    this._pageVisible = true
    appearance.applyToPage(this)
    const result = originalOnShow ? originalOnShow.apply(this, arguments) : undefined
    restorePendingFile(this)
    return result
  }

  pageOptions.onHide = function () {
    this._pageVisible = false
    return originalOnHide ? originalOnHide.apply(this, arguments) : undefined
  }

  pageOptions.onUnload = function () {
    this._pageVisible = false
    this._pageDisposed = true
    return originalOnUnload ? originalOnUnload.apply(this, arguments) : undefined
  }

  if (!pageOptions.onShareAppMessage) {
    pageOptions.onShareAppMessage = function () {
      return {
        title: shareTitle(this),
        path: sharePath(this),
        imageUrl: SHARE_IMAGE
      }
    }
  }

  if (!pageOptions.onShareTimeline) {
    pageOptions.onShareTimeline = function () {
      return {
        title: shareTitle(this),
        query: this.route === 'pages/image-editor/index' && this.data.tool ? 'tool=' + this.data.tool.key : isPrivateRoute(this.route) ? 'shareLanding=1' : 'from=timeline',
        imageUrl: SHARE_IMAGE
      }
    }
  }

  Page(pageOptions)
}

module.exports = createShareablePage

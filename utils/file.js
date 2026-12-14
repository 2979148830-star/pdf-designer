const { MAX_FILE_SIZE, MAX_IMAGE_FILE_SIZE } = require('./constants')
const api = require('./api')
const uploadProgress = require('./upload-progress')
const unprocessed = require('./unprocessed')
const pdfSelection = require('./pdf-selection')
const { readPdfMetadata } = require('./pdf-metadata')
const { preparationError } = require('./pdf-validation')

function getExtension(name) {
  const value = String(name || '')
  const index = value.lastIndexOf('.')
  return index > -1 ? value.slice(index + 1).toLowerCase() : ''
}

function formatFileSize(bytes) {
  const size = Number(bytes) || 0
  if (size < 1024) return size + 'B'
  if (size < 1024 * 1024) return (size / 1024).toFixed(1) + 'KB'
  return (size / 1024 / 1024).toFixed(2) + 'MB'
}

function validateFile(file, extensions, maxSize) {
  const limit = maxSize || MAX_FILE_SIZE
  const extension = getExtension(file.name || file.path || file.tempFilePath)
  if (extensions && extensions.length && extensions.indexOf(extension) === -1) {
    return { valid: false, message: '不支持 .' + (extension || '未知') + ' 格式' }
  }
  if ((file.size || 0) > limit) {
    return { valid: false, message: '文件不能超过' + Math.round(limit / 1024 / 1024) + 'MB' }
  }
  return { valid: true }
}

function normalizeFile(file, index) {
  const path = file.path || file.tempFilePath || ''
  const fallback = '文件' + ((index || 0) + 1) + '.' + (getExtension(path) || 'pdf')
  return {
    name: file.name || fallback,
    path: path,
    size: file.size || 0,
    sizeText: formatFileSize(file.size || 0),
    type: getExtension(file.name || path),
    typeUpper: getExtension(file.name || path).toUpperCase()
  }
}

function isUserCancel(error) {
  const message = String((error && (error.errMsg || error.message)) || error || '').toLowerCase()
  return message.indexOf('cancel') > -1 || message.indexOf('取消') > -1
}

function withMockPdfMetadata(file) {
  const pageCount = Math.max(2, Number(file.pageCount) || 12)
  const pages = file.pages && file.pages.length
    ? file.pages
    : Array.from({ length: pageCount }, (_, index) => ({ number: index + 1, thumbnailUrl: '' }))
  return Object.assign({}, file, { pageCount, pages })
}

function showValidationError(message) {
  wx.showToast({ title: message, icon: 'none', duration: 2200 })
}

function compressImageForUpload(file) {
  if (!file || !file.path || file.size <= 4 * 1024 * 1024 || typeof wx.compressImage !== 'function' || !['jpg', 'jpeg'].includes(file.type)) {
    return Promise.resolve(file)
  }
  return new Promise(resolve => {
    wx.compressImage({
      src: file.path,
      quality: 78,
      compressedWidth: 2400,
      success(result) {
        if (!result || !result.tempFilePath) return resolve(file)
        const next = Object.assign({}, file, { path: result.tempFilePath })
        if (typeof wx.getFileInfo !== 'function') return resolve(next)
        wx.getFileInfo({
          filePath: result.tempFilePath,
          success(info) { resolve(Object.assign(next, { size: Number(info.size) || file.size, sizeText: formatFileSize(Number(info.size) || file.size) })) },
          fail() { resolve(next) }
        })
      },
      fail() { resolve(file) }
    })
  })
}

function selectionError(error, fallback) {
  if (isUserCancel(error)) return error
  const value = new Error(fallback)
  value.code = 'FILE_PICKER_UNAVAILABLE'
  value.cause = error
  showValidationError(fallback)
  return value
}

function chooseDocument(options) {
  const config = options || {}
  const extensions = config.extensions || []
  const count = Math.max(1, Math.min(9, Number(config.count) || 1))
  return new Promise((resolve, reject) => {
    wx.chooseMessageFile({
      count: count,
      type: 'file',
      extension: extensions,
      success(res) {
        const files = (res.tempFiles || []).map(normalizeFile)
        const invalid = files.find(file => !validateFile(file, extensions, config.maxSize).valid)
        if (invalid) {
          const result = validateFile(invalid, extensions, config.maxSize)
          showValidationError(result.message)
          reject(new Error(result.message))
          return
        }
        resolve(files)
      },
      fail(error) {
        reject(selectionError(error, '未能打开文件选择，请重试'))
      }
    })
  })
}

async function choosePdf(count) {
  const pages = getCurrentPages()
  const page = pages && pages[pages.length - 1]
  const localFiles = await chooseDocument({ count: Math.max(1, Math.min(9, Number(count) || 1)), extensions: ['pdf'] })
  if (page && page._pageDisposed) throw pdfSelection.staleError()
  const resumeRoute = page && page.route ? '/' + page.route : ''
  const toolKey = resumeRoute.split('/')[2] || ''
  const saveUploaded = file => unprocessed.add(file, { resumeRoute, toolKey, toolName: toolKey || 'PDF文件' })
  const files = pdfSelection.show(page, localFiles)
  if (api.MOCK_MODE) {
    const mocked = files.map(file => Object.assign({}, withMockPdfMetadata(file), { preparing: false }))
    mocked.forEach(file => pdfSelection.update(page, file, file))
    mocked.forEach(saveUploaded)
    return mocked
  }
  files.forEach(file => {
    readPdfMetadata(file).then(metadata => {
      if (!metadata || !pdfSelection.contains(page, file)) return
      const current = page.data.file || page.data.files.find(item => item.selectionId === file.selectionId)
      if (current.preparing) pdfSelection.update(page, file, metadata)
    })
  })
  const uploadId = uploadProgress.begin('正在后台上传PDF', { scope: page && page.route, phase: 'selection' })
  const uploaded = []
  try {
    const total = Math.max(1, files.length)
    for (let index = 0; index < files.length; index += 1) {
      const file = files[index]
      if (page && !pdfSelection.contains(page, file)) continue
      const uploadedFile = await api.ensureUploaded(file, detail => {
        const currentProgress = detail.stage === 'registering' ? 100 : Math.max(0, Math.min(100, Number(detail.progress) || 0))
        const progress = Math.round(((index + currentProgress / 100) / total) * 100)
        const stage = detail.stage === 'registering'
          ? '正在读取第 ' + (index + 1) + ' / ' + total + ' 个PDF'
          : '正在上传第 ' + (index + 1) + ' / ' + total + ' 个PDF'
        uploadProgress.update(progress, stage, uploadId)
        pdfSelection.update(page, file, { preparationProgress: currentProgress, preparationStage: detail.stage === 'uploading' && currentProgress < 100 ? '正在后台上传 ' + currentProgress + '%' : '上传完成，正在读取页面' })
        if (detail.file && detail.file.pageCount) pdfSelection.update(page, file, { pageCount: detail.file.pageCount, pages: detail.file.pages || [] })
      })
      if (page && !pdfSelection.contains(page, file)) continue
      const ready = Object.assign({}, uploadedFile, { preparing: false, preparationProgress: 100, preparationStage: '', prepareError: '' })
      const validationError = preparationError(page && page.route, ready)
      if (validationError) {
        pdfSelection.update(page, file, Object.assign({}, ready, { prepareError: validationError }))
      } else pdfSelection.update(page, file, ready)
      uploaded.push(ready)
      saveUploaded(ready)
    }
    if (!uploaded.length || (page && page._pageDisposed)) throw pdfSelection.staleError()
    return uploaded
  } catch (error) {
    if (error.code !== 'PDF_SELECTION_STALE') {
      files.forEach(file => {
        if (!uploaded.some(item => item.selectionId === file.selectionId) && pdfSelection.contains(page, file)) pdfSelection.update(page, file, { preparing: false, prepareError: error.message || '读取失败，请移除后重新选择' })
      })
      if (!page || (!page._pageDisposed && page._pageVisible !== false)) wx.showToast({ title: error.message || 'PDF读取失败', icon: 'none', duration: 2400 })
    }
    throw error
  } finally {
    uploadProgress.clear(uploadId)
  }
}

function choosePdfLocal(count) {
  return chooseDocument({ count: Math.max(1, Math.min(9, Number(count) || 1)), extensions: ['pdf'] })
}

function chooseImages(count, options) {
  const original = !options || options.original !== false
  const allowedExtensions = ['jpg', 'jpeg', 'png', 'webp']
  const selectionCount = Math.max(1, Math.min(9, Number(count) || 9))
  return new Promise((resolve, reject) => {
    const success = async res => {
      const list = res.tempFiles && res.tempFiles.length ? res.tempFiles : (res.tempFilePaths || []).map(path => ({ path }))
      const files = list.map((file, index) => {
        const normalized = normalizeFile(file, index)
        if (!normalized.type) normalized.type = 'jpg'
        normalized.typeUpper = normalized.type.toUpperCase()
        if (!file.name) normalized.name = '图片' + (index + 1) + '.' + normalized.type
        return normalized
      })
      await Promise.all(files.map(file => {
        if (file.size || typeof wx.getFileInfo !== 'function') return Promise.resolve()
        return new Promise(resolve => wx.getFileInfo({ filePath: file.path,
          success(info) { file.size = Number(info.size) || 0; file.sizeText = formatFileSize(file.size); resolve() },
          fail() { resolve() }
        }))
      }))
      const invalidType = files.find(file => allowedExtensions.indexOf(file.type) === -1)
      if (invalidType) {
        const message = '图片仅支持 JPG、PNG、WEBP 格式'
        showValidationError(message)
        reject(new Error(message))
        return
      }
      const invalid = files.find(file => (file.size || 0) > MAX_IMAGE_FILE_SIZE)
      if (invalid) {
        showValidationError('单张图片不能超过10MB')
        reject(new Error('图片过大'))
        return
      }
      if (original) resolve(files)
      else Promise.all(files.map(compressImageForUpload)).then(resolve).catch(() => resolve(files))
    }
    if (wx.chooseMedia) {
      wx.chooseMedia({ count: selectionCount, mediaType: ['image'], sourceType: ['album', 'camera'], sizeType: [original ? 'original' : 'compressed'], success, fail: error => reject(selectionError(error, '未能打开图片选择，请重试')) })
    } else {
      wx.chooseImage({ count: selectionCount, sourceType: ['album', 'camera'], sizeType: [original ? 'original' : 'compressed'], success, fail: error => reject(selectionError(error, '未能打开图片选择，请重试')) })
    }
  })
}

function previewFile(file) {
  if (!file || !file.path) return
  wx.openDocument({ filePath: file.path, showMenu: true, fail: () => wx.showToast({ title: '当前文件暂不可预览', icon: 'none' }) })
}

module.exports = { getExtension, formatFileSize, validateFile, isUserCancel, chooseDocument, choosePdf, choosePdfLocal, chooseImages, previewFile, readPdfMetadata }

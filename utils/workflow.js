const task = require('./task')
const { openTaskDetail } = require('./result-navigation')
const uploadProgress = require('./upload-progress')
const api = require('./api')
const pdfSelection = require('./pdf-selection')

function isActive(page) {
  if (page._pageDisposed || page._pageVisible === false) return false
  const pages = getCurrentPages()
  return pages.length > 0 && pages[pages.length - 1] === page
}

async function submitTask(page, options) {
  if (page.data.loading || page._pageDisposed) return null
  if (pdfSelection.blocked(page)) { wx.showToast({ title: '请等待文件准备完成，失败文件需重新选择', icon: 'none' }); return null }
  const config = options || {}
  const onUploadProgress = config.onUploadProgress
  const onProcessing = config.onProcessing
  const onCreated = config.onCreated
  page.setData({ loading: true, uploadProgress: 0, uploadStage: '准备上传文件' })
  const uploadId = uploadProgress.begin('准备上传文件')
  try {
    await api.ensureToolAvailable(config.toolKey, config.params)
    const result = await task.submitTask(Object.assign({}, config, {
      returnAfterCreate: true,
      onUploadProgress: detail => {
        const count = Math.max(1, Number(detail.count) || 1)
        const index = Math.max(0, Number(detail.index) || 0)
        const currentProgress = detail.stage === 'registering' ? 100 : Math.max(0, Math.min(100, Number(detail.progress) || 0))
        const progress = Math.round(((index + currentProgress / 100) / count) * 100)
        const stage = detail.stage === 'registering'
          ? (count > 1 ? '第 ' + (index + 1) + ' / ' + count + ' 个文件已上传，正在校验' : '上传完成，正在校验文件')
          : (count > 1 ? '正在上传第 ' + (index + 1) + ' / ' + count + ' 个文件' : '正在上传文件')
        if (!page._pageDisposed) page.setData({ uploadProgress: progress, uploadStage: stage })
        uploadProgress.update(progress, stage, uploadId)
        if (onUploadProgress && !page._pageDisposed) onUploadProgress(detail)
      },
      onProcessing: () => {
        if (isActive(page)) wx.hideLoading()
        if (!page._pageDisposed) page.setData({ uploadProgress: 100, uploadStage: '上传完成，正在处理' })
        uploadProgress.update(100, '上传完成，正在处理', uploadId)
        if (onProcessing && !page._pageDisposed) onProcessing()
      },
      onCreated: async item => {
        uploadProgress.clear(uploadId)
        if (!isActive(page)) return
        try {
          if (onCreated) await onCreated(item)
          else await openTaskDetail(item.id || item.taskId)
        } catch (error) {
          if (isActive(page)) wx.showToast({ title: '任务已创建，请到文件页查看', icon: 'none' })
        }
      }
    }))
    uploadProgress.clear(uploadId)
    if (!page._pageDisposed) page.setData({ loading: false, uploadProgress: -1, uploadStage: '' })
    return result
  } catch (error) {
    if (isActive(page)) wx.hideLoading()
    uploadProgress.clear(uploadId)
    if (!page._pageDisposed) page.setData({ loading: false, uploadProgress: -1, uploadStage: '' })
    if (isActive(page)) wx.showToast({ title: error.message || '处理失败，请重试', icon: 'none', duration: 2600 })
    return null
  }
}

module.exports = { submitTask }

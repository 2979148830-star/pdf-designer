const cloud = require('wx-server-sdk')
const names = require('./themes.json')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })

// Only these public theme assets may be signed. User uploads remain private.
const ROOT = 'cloud://your-cloud-env.your-cloud-bucket/themes/'
const allowed = new Set(names.map(name => ROOT + name))

exports.main = async (event = {}) => {
  if (!Array.isArray(event.fileList) || event.fileList.length > 50 ||
      event.fileList.some(id => typeof id !== 'string')) {
    return { code: 'INVALID_INPUT', fileList: [] }
  }
  const ids = Array.from(new Set(event.fileList))
  const approved = ids.filter(id => allowed.has(id))
  let signed = []
  if (approved.length) {
    try {
      const result = await cloud.getTempFileURL({
        fileList: approved.map(fileID => ({ fileID, maxAge: 600 }))
      })
      signed = result.fileList || []
    } catch (error) {
      return { code: 'STORAGE_REQUEST_FAILED', fileList: ids.map(fileID => ({ fileID, status: 1, errMsg: 'STORAGE_REQUEST_FAILED' })) }
    }
  }
  return {
    code: 'SUCCESS', expiresIn: 600,
    fileList: ids.map(fileID => {
      if (!allowed.has(fileID)) return { fileID, status: 1, errMsg: 'THEME_NOT_ALLOWED' }
      const item = signed.find(file => file.fileID === fileID)
      const url = item && (item.tempFileURL || item.tempFileUrl)
      const success = item && (Number(item.status) === 0 || item.code === 'SUCCESS') && /^https:\/\//.test(url || '')
      return success ? { fileID, status: 0, tempFileURL: url } : { fileID, status: 1, errMsg: 'THEME_NOT_FOUND' }
    })
  }
}

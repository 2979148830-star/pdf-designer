const api = require('./api')
const isImage = file => /^(jpg|jpeg|png|webp)$/i.test(String(file && (file.extension || String(file.name || '').split('.').pop()) || ''))
async function downloadImage(file) {
  if (!/\.webp$/i.test(file.name || '')) return api.downloadToTemp(file)
  const pngUrl = value => value ? value + (value.includes('?') ? '&' : '?') + 'image_format=png' : ''
  const info = Object.assign({}, file, { cloudFileId: '', name: file.name.replace(/\.webp$/i, '.png'), path: pngUrl(file.path), url: pngUrl(file.url) })
  return api.downloadToTemp(info)
}
async function preview(file, isActive) {
  const downloaded = await downloadImage(file)
  if (isActive && !isActive()) return false
  await new Promise((resolve, reject) => wx.previewImage({ current: downloaded.tempFilePath, urls: [downloaded.tempFilePath], success: resolve, fail: reject }))
}
async function save(file, isActive) {
  const downloaded = await downloadImage(file)
  if (isActive && !isActive()) return false
  await new Promise((resolve, reject) => wx.saveImageToPhotosAlbum({ filePath: downloaded.tempFilePath, success: resolve, fail: reject }))
  return true
}
function saveError(error) {
  if (/auth|deny|denied|permission/i.test(String(error && (error.errMsg || error.message) || ''))) {
    wx.showModal({ title: '需要相册权限', content: '请在小程序设置中允许保存到相册，然后重试。', confirmText: '打开设置', success: res => { if (res.confirm) wx.openSetting({}) } })
  } else wx.showToast({ title: error && error.message || '保存失败，请在手机上重试', icon: 'none' })
}
module.exports = { isImage, preview, save, saveError }

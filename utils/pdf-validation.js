function preparationError(route, file) {
  if (!file) return ''
  if (file.encrypted && ['pages/signature/index', 'pages/page-decoration/index', 'pages/pdf-encrypt/index'].includes(route)) {
    return route === 'pages/pdf-encrypt/index' ? '文件已经加密，请使用修改密码功能' : '暂不支持受密码保护的PDF，请重新选择'
  }
  if (!file.encrypted && ['pages/pdf-decrypt/index', 'pages/change-password/index'].includes(route)) return '请选择已加密PDF'
  return ''
}
module.exports = { preparationError }

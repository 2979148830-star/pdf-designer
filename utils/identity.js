let cachedInstallationId = ''
const STORAGE_KEY = 'pdf-toolbox-installation-id'

function createInstallationId() {
  return 'anon-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12)
}

function getInstallationId() {
  if (cachedInstallationId) return cachedInstallationId
  try {
    const stored = wx.getStorageSync(STORAGE_KEY)
    if (stored) {
      cachedInstallationId = stored
      return cachedInstallationId
    }
  } catch (error) {}
  cachedInstallationId = createInstallationId()
  try { wx.setStorageSync(STORAGE_KEY, cachedInstallationId) } catch (error) {}
  return cachedInstallationId
}

function restoreInstallationId(value) {
  if (value) {
    cachedInstallationId = value
    try { wx.setStorageSync(STORAGE_KEY, cachedInstallationId) } catch (error) {}
  }
  return getInstallationId()
}

module.exports = { getInstallationId, restoreInstallationId }

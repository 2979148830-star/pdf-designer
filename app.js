const analytics = require('./utils/analytics')
const APP_CONFIG = require('./config/app')
const api = require('./utils/api')

App({
  onLaunch() {
    if (APP_CONFIG.CLOUD_MODE && wx.cloud) {
      wx.cloud.init({ env: APP_CONFIG.CLOUD_ENV_ID, traceUser: true })
      api.warmup().catch(() => {})
    }
    analytics.track('app_launch')
  },
  globalData: {
    brandName: '万能PDF工具箱',
    version: APP_CONFIG.VERSION
  }
})

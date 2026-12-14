const adManager = require('../../utils/ad-manager')
const analytics = require('../../utils/analytics')

Component({
  properties: { adType: { type: String, value: 'resultBannerAd' } },
  data: { visible: false, adUnitId: '', custom: false },
  lifetimes: {
    attached() {
      const config = adManager.loadBannerAd({ adType: this.data.adType })
      if (config) this.setData({ visible: true, adUnitId: config.adUnitId, custom: this.data.adType === 'homeNativeAd' })
    }
  },
  methods: {
    onAdLoad(event) {
      analytics.track('ad_load', { adType: this.data.adType, status: 'success' })
      analytics.track('ad_show', { adType: this.data.adType, status: 'success' })
      this.triggerEvent('adload', event.detail)
    },
    onAdError(event) { analytics.track('ad_error', { adType: this.data.adType, status: 'failed', errorCode: event.detail && event.detail.errCode }); this.setData({ visible: false }); this.triggerEvent('aderror', event.detail) },
    onAdClose(event) { analytics.track('ad_close', { adType: this.data.adType }); this.triggerEvent('adclose', event.detail) }
  }
})

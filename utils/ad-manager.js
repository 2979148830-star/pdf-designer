const ADS_CONFIG = require('../config/ads')
const analytics = require('./analytics')

const instances = {}

function isAvailable(adType) {
  return Boolean(ADS_CONFIG.enabled && ADS_CONFIG[adType])
}

function emit(eventName, adType, callback, detail) {
  const failed = eventName === 'ad_error' || Boolean(detail && detail.errCode)
  analytics.track(eventName, { adType, status: failed ? 'failed' : 'success', errorCode: detail && detail.errCode })
  if (typeof callback === 'function') callback(detail)
}

function loadBannerAd(options) {
  const config = options || {}
  const adType = config.adType || 'resultBannerAd'
  if (!isAvailable(adType)) return null
  analytics.track('ad_request', { adType })
  return { adUnitId: ADS_CONFIG[adType], enabled: true }
}

function loadRewardVideoAd(options) {
  const config = options || {}
  const adType = 'rewardVideoAd'
  if (!isAvailable(adType) || !wx.createRewardedVideoAd) return Promise.resolve(false)
  analytics.track('ad_request', { adType })
  const ad = instances[adType] || wx.createRewardedVideoAd({ adUnitId: ADS_CONFIG[adType] })
  instances[adType] = ad
  ad.onLoad(() => emit('ad_load', adType, config.onAdLoad))
  ad.onError(error => emit('ad_error', adType, config.onAdError, error))
  ad.onClose(result => {
    emit('ad_close', adType, config.onAdClose, result)
    if (result && result.isEnded) analytics.track('reward_granted', { adType, status: 'success' })
  })
  const show = () => ad.show().then(() => {
    analytics.track('ad_show', { adType })
    return true
  })
  return show().catch(() => ad.load().then(show).catch(error => {
    emit('ad_error', adType, config.onAdError, error)
    return false
  }))
}

function loadInterstitialAd(options) {
  const config = options || {}
  const adType = 'interstitialAd'
  if (!isAvailable(adType) || !wx.createInterstitialAd) return Promise.resolve(false)
  analytics.track('ad_request', { adType })
  const ad = instances[adType] || wx.createInterstitialAd({ adUnitId: ADS_CONFIG[adType] })
  instances[adType] = ad
  ad.onLoad(() => emit('ad_load', adType, config.onAdLoad))
  ad.onError(error => emit('ad_error', adType, config.onAdError, error))
  ad.onClose(result => emit('ad_close', adType, config.onAdClose, result))
  return ad.show().then(() => { analytics.track('ad_show', { adType }); return true }).catch(() => false)
}

function destroyAd(adType) {
  if (!adType) {
    Object.keys(instances).forEach(key => destroyAd(key))
    return
  }
  const instance = instances[adType]
  if (instance && typeof instance.destroy === 'function') instance.destroy()
  delete instances[adType]
}

module.exports = { isAvailable, loadBannerAd, loadRewardVideoAd, loadInterstitialAd, destroyAd }

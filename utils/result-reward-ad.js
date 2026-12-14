const ADS_CONFIG = require('../config/ads')

function isEnabled() {
  return Boolean(ADS_CONFIG.enabled)
}

// One controller per page: rewarded video instances cannot be shared across pages.
function createResultRewardAd() {
  let ad = null
  let disposed = false
  let pending = null
  let phase = 'idle'
  let timer = null

  function finish(completed, error) {
    if (!pending) return
    const current = pending
    pending = null
    phase = 'idle'
    clearTimeout(timer)
    timer = null
    if (error) current.reject(error)
    else current.resolve(completed)
  }

  function onClose(result) {
    if (!pending || phase === 'confirming') return
    // Do not grant access for missing/ambiguous completion data.
    const completed = Boolean(result && result.isEnded === true)
    if (!completed && !disposed) wx.showToast({ title: '完整观看视频后即可打开文件', icon: 'none' })
    finish(completed)
  }

  function onError(error) {
    console.error('激励视频广告加载或播放失败', error)
    // During show/load, their rejected promises drive the single retry below.
    if (phase === 'showing') finish(false, new Error('广告播放失败，请稍后重试'))
  }

  function releaseAd() {
    if (!ad) return
    const current = ad
    ad = null
    if (typeof current.offClose === 'function') current.offClose(onClose)
    if (typeof current.offError === 'function') current.offError(onError)
    if (typeof current.destroy === 'function') current.destroy()
  }

  function initialize() {
    if (disposed || ad || !isEnabled()) return
    if (!ADS_CONFIG.rewardVideoAd) throw new Error('广告位尚未配置，请稍后重试')
    if (typeof wx.createRewardedVideoAd !== 'function') throw new Error('当前微信版本不支持激励视频，请更新微信')
    ad = wx.createRewardedVideoAd({ adUnitId: ADS_CONFIG.rewardVideoAd })
    ad.onClose(onClose)
    ad.onError(onError)
  }

  async function show(current) {
    const active = () => !disposed && pending === current
    try { initialize() } catch (error) { finish(false, error); return }
    try {
      const instance = ad
      phase = 'loading'
      // This timer only bounds loading; it never grants access or times playback.
      timer = setTimeout(() => {
        if (!active() || phase !== 'loading') return
        finish(false, new Error('广告加载超时，请稍后重试'))
        releaseAd()
      }, 20000)
      try {
        await instance.show()
      } catch (error) {
        if (!active()) return
        await instance.load()
        if (!active()) return
        await instance.show()
      }
      if (!active()) return
      clearTimeout(timer)
      timer = null
      phase = 'showing'
      // show() resolving means visible, not watched. Only onClose grants access.
    } catch (error) {
      if (!active()) return
      console.error('激励视频广告显示失败', error)
      finish(false, new Error('广告暂时无法播放，请稍后重试'))
    }
  }

  function request() {
    if (disposed || pending) return Promise.resolve(false)
    if (!isEnabled()) return Promise.resolve(true)
    return new Promise((resolve, reject) => {
      const current = { resolve, reject }
      pending = current
      phase = 'confirming'
      wx.showModal({
        title: '观看视频后打开',
        content: '为了承担服务器和文件处理的运行成本，我们不得不加入视频广告。给你带来不便，实在抱歉，也感谢你的理解与支持。\n\n完整观看一段激励视频后，将自动打开本次选择的文件。提前关闭广告不会打开文件。',
        confirmText: '观看视频',
        cancelText: '暂不开启',
        success(result) {
          if (disposed || pending !== current) return
          if (result.confirm) show(current)
          else finish(false)
        },
        fail() { if (pending === current) finish(false) }
      })
    })
  }

  function destroy() {
    disposed = true
    finish(false)
    releaseAd()
  }

  // Pre-create during onLoad, but defer unsupported-client errors to a user tap.
  try { initialize() } catch (error) { console.error('激励视频广告初始化失败', error) }
  return { request, destroy }
}

module.exports = { isEnabled, createResultRewardAd }

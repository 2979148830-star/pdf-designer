// Keep scrolling content below the native status bar and menu capsule.
function init(page) {
  let info = {}
  let menu = null
  try {
    info = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync()
    menu = wx.getMenuButtonBoundingClientRect ? wx.getMenuButtonBoundingClientRect() : null
  } catch (error) {}
  const status = Number.isFinite(info.statusBarHeight) && info.statusBarHeight >= 0 ? info.statusBarHeight : 20
  const navigation = menu && menu.height > 0 && menu.top >= status
    ? (menu.top - status) * 2 + menu.height : 44
  page.setData({ safeTopHeight: status, safeNavigationHeight: status + navigation, topScrolled: false })
}

function onScroll(page, event) {
  const topScrolled = event.scrollTop > 8
  if (page.data.topScrolled !== topScrolled) page.setData({ topScrolled })
}

module.exports = { init, onScroll }

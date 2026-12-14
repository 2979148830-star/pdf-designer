Component({
  properties: {
    title: { type: String, value: '' }
  },
  data: {
    statusBarHeight: 20,
    navigationHeight: 44,
    titleMaxWidth: 160
  },
  lifetimes: {
    attached() {
      const windowInfo = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync()
      const menuRect = wx.getMenuButtonBoundingClientRect ? wx.getMenuButtonBoundingClientRect() : null
      const statusBarHeight = Number.isFinite(windowInfo.statusBarHeight) && windowInfo.statusBarHeight >= 0
        ? windowInfo.statusBarHeight : 20
      const navigationHeight = menuRect && menuRect.height > 0 && menuRect.top >= statusBarHeight
        ? (menuRect.top - statusBarHeight) * 2 + menuRect.height
        : 44
      const rightGuard = menuRect && menuRect.left
        ? windowInfo.windowWidth - menuRect.left + 8
        : 56
      const sideGuard = Math.max(rightGuard, 56)

      this.setData({
        statusBarHeight,
        navigationHeight,
        titleMaxWidth: Math.max(windowInfo.windowWidth - sideGuard * 2 - 16, 120)
      })
    }
  },
  methods: {
    goBack() {
      if (getCurrentPages().length > 1) {
        wx.navigateBack({ delta: 1 })
        return
      }
      wx.switchTab({ url: '/pages/home/index' })
    }
  }
})

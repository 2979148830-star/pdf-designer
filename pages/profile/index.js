const createShareablePage = require('../../utils/share')
const topSafeArea = require('../../utils/top-safe-area')
const { TOOL_GROUPS } = require('../../utils/constants')
const { IMAGE_TOOLS } = require('../../utils/image-tools')
const appearance = require('../../utils/appearance')
const APP_CONFIG = require('../../config/app')

createShareablePage({
  data: {
    version: APP_CONFIG.VERSION,
    toolCount: TOOL_GROUPS.reduce((count, group) => count + group.tools.length, 0) + IMAGE_TOOLS.length,
    pdfToolCount: TOOL_GROUPS.reduce((count, group) => count + group.tools.length, 0),
    imageToolCount: IMAGE_TOOLS.length,
    styleCount: appearance.PRESETS.length,
    introductionVisible: false,
    introductionHeight: 560,
    introductionTop: 100,
    contactWechat: '',
    serviceTags: ['萌宠卡通', '治愈风景', '东西方艺术', '你的灵感']
  },
  onLoad() { topSafeArea.init(this) },
  onPageScroll(event) { topSafeArea.onScroll(this, event) },
  onShow() { if (this.getTabBar()) this.getTabBar().setData({ selected: 4 }) },
  onHide() { this.closeIntroduction() },
  openIntroduction() {
    const info = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync()
    const menu = wx.getMenuButtonBoundingClientRect ? wx.getMenuButtonBoundingClientRect() : null
    const top = Math.max((info.statusBarHeight || 20) + 44, menu && menu.bottom ? menu.bottom + 12 : 0)
    const bottom = info.safeArea ? Math.max(0, info.screenHeight - info.safeArea.bottom) : 20
    const available = Math.max(200, info.windowHeight - top - bottom - 24)
    const height = Math.min(660, available)
    this.setData({ introductionVisible: true, introductionHeight: height, introductionTop: top + (available - height) / 2 })
  },
  closeIntroduction() { this.setData({ introductionVisible: false }) },
  stopIntroductionTouch() {},
  copyWechat() {
    wx.setClipboardData({
      data: this.data.contactWechat,
      success: () => wx.showToast({ title: '微信号已复制', icon: 'success' }),
      fail: () => wx.showToast({ title: '复制失败，请长按微信号复制', icon: 'none' })
    })
  },
  openFiles() { wx.switchTab({ url: '/pages/files/index' }) },
  openImages() { wx.switchTab({ url: '/pages/images/index' }) },
  openHelp() { wx.switchTab({ url: '/pages/help/index' }) },
  openAppearance() { wx.navigateTo({ url: '/pages/appearance/index' }) },
  openContentSafety() { wx.navigateTo({ url: '/pages/content-safety/index' }) },
  about() {
    wx.showModal({
      title: '关于万能PDF工具箱',
      content: `当前版本 ${this.data.version}\n\n提供 ${this.data.pdfToolCount} 项 PDF 与办公文件工具、${this.data.imageToolCount} 项图片工具，支持压缩、转换、裁剪、抠图、修复和标注。\n\n本次更新：选择文件后先显示信息，PDF页数在读取成功后显示，预览逐步加载；“文件”页可查看和删除本地缓存。\n\n风格库共 ${this.data.styleCount} 款，PDF与图片分组及五个主页面可分别换肤，也可随机搭配；保存后沿用你的选择。\n\nPDF单文件上限50MB，图片单张上限10MB；任务文件默认24小时清理，请及时保存结果。\n\n使用方法见“帮助中心”；喜欢的新风格也欢迎联系作者。`,
      showCancel: false,
      confirmText: '我知道了'
    })
  }
})

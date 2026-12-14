const createShareablePage = require('../../utils/share')
const topSafeArea = require('../../utils/top-safe-area')
const { IMAGE_GROUPS, IMAGE_TOOLS } = require('../../utils/image-tools')
const RECENT_KEY = 'pdf_toolbox_recent_image_tools'
createShareablePage({
  data: { emptyTheme: {}, pageTheme: {}, cardThemes: {}, keyword: '', visibleGroups: IMAGE_GROUPS, matchedCount: IMAGE_TOOLS.length, recentTools: [] },
  onLoad() { topSafeArea.init(this) },
  onPageScroll(event) { topSafeArea.onScroll(this, event) },
  onShow() {
    if (this.getTabBar()) this.getTabBar().setData({ selected: 1 })
    const stored = wx.getStorageSync(RECENT_KEY)
    this.setData({ recentTools: (Array.isArray(stored) ? stored : []).map(key => IMAGE_TOOLS.find(tool => tool.key === key)).filter(Boolean) })
  },
  searchTools(event) {
    const keyword = String(event.detail.value || '').trim()
    const search = keyword.toLowerCase()
    const visibleGroups = IMAGE_GROUPS.map(group => Object.assign({}, group, {
      tools: group.tools.filter(tool => (tool.name + tool.description + group.title + tool.key).toLowerCase().includes(search))
    })).filter(group => group.tools.length)
    this.setData({ keyword, visibleGroups, matchedCount: visibleGroups.reduce((count, group) => count + group.tools.length, 0) })
  },
  clearSearch() { this.setData({ keyword: '', visibleGroups: IMAGE_GROUPS, matchedCount: IMAGE_TOOLS.length }) },
  openTool(event) {
    const tool = event.detail
    const stored = wx.getStorageSync(RECENT_KEY)
    const recent = (Array.isArray(stored) ? stored : []).filter(key => key !== tool.key)
    wx.setStorageSync(RECENT_KEY, [tool.key, ...recent].slice(0, 4))
    wx.navigateTo({ url: tool.path })
  }
})

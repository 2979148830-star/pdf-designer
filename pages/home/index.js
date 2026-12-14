const createShareablePage = require('../../utils/share')
const { TOOL_GROUPS } = require('../../utils/constants')
const analytics = require('../../utils/analytics')
const ADS_CONFIG = require('../../config/ads')

const RECENT_TOOLS_KEY = 'pdf_toolbox_recent_tools'
const STYLE_NOTICE_KEY = 'pdf_toolbox_style_notice_seen_v1'
let styleNoticeSeenInSession = false
const ALL_TOOLS = TOOL_GROUPS.reduce((list, group) => list.concat(group.tools.map(tool => ({ ...tool, color: group.color, groupTitle: group.title }))), [])

createShareablePage({
  data: {
    emptyTheme: {},
    pageTheme: {},
    cardThemes: {},
    groups: TOOL_GROUPS,
    visibleGroups: TOOL_GROUPS,
    keyword: '',
    matchedCount: ALL_TOOLS.length,
    totalCount: ALL_TOOLS.length,
    recentTools: [],
    styleNoticeVisible: false,
    adsEnabled: ADS_CONFIG.enabled && Boolean(ADS_CONFIG.homeNativeAd)
  },
  onShow() {
    if (this.getTabBar()) this.getTabBar().setData({ selected: 0 })
    this.loadRecentTools()
    this.showStyleNoticeOnce()
    analytics.track('home_view')
  },
  showStyleNoticeOnce() {
    if (styleNoticeSeenInSession) return
    try {
      if (wx.getStorageSync(STYLE_NOTICE_KEY)) {
        styleNoticeSeenInSession = true
        return
      }
      wx.setStorageSync(STYLE_NOTICE_KEY, true)
    } catch (error) {
      // Keep the home page usable if local storage is unavailable.
    }
    styleNoticeSeenInSession = true
    this.setData({ styleNoticeVisible: true })
  },
  closeStyleNotice() { this.setData({ styleNoticeVisible: false }) },
  openStyleSettings() {
    this.closeStyleNotice()
    wx.navigateTo({ url: '/pages/appearance/index' })
  },
  stopStyleNoticeTouch() {},
  loadRecentTools() {
    const recentKeys = wx.getStorageSync(RECENT_TOOLS_KEY) || []
    const recentTools = recentKeys.map(key => ALL_TOOLS.find(tool => tool.key === key)).filter(Boolean)
    this.setData({ recentTools })
  },
  searchTools(event) {
    const keyword = (event.detail.value || '').trim().toLowerCase()
    if (!keyword) {
      this.setData({ keyword: '', visibleGroups: TOOL_GROUPS, matchedCount: ALL_TOOLS.length })
      return
    }
    const visibleGroups = TOOL_GROUPS.map(group => ({
      ...group,
      tools: group.tools.filter(tool => `${tool.name}${tool.key}${group.title}`.toLowerCase().includes(keyword))
    })).filter(group => group.tools.length)
    const matchedCount = visibleGroups.reduce((count, group) => count + group.tools.length, 0)
    this.setData({ keyword: event.detail.value, visibleGroups, matchedCount })
  },
  clearSearch() {
    this.setData({ keyword: '', visibleGroups: TOOL_GROUPS, matchedCount: ALL_TOOLS.length })
  },
  openTool(event) {
    const tool = event.detail
    const recentKeys = (wx.getStorageSync(RECENT_TOOLS_KEY) || []).filter(key => key !== tool.key)
    wx.setStorageSync(RECENT_TOOLS_KEY, [tool.key, ...recentKeys].slice(0, 4))
    analytics.track('tool_click', { toolType: tool.key })
    wx.navigateTo({ url: tool.path })
  }
})

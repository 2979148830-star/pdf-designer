const createShareablePage = require('../../utils/share')
const topSafeArea = require('../../utils/top-safe-area')
const { ARTICLES, CATEGORY_LABELS, POPULAR_IDS, QUICK_ENTRIES, TUTORIAL_GROUPS, getArticle, searchArticles } = require('../../utils/help-content')

function navigate(url) { wx.navigateTo({ url }) }

createShareablePage({
  data: {
    keyword: '', searching: false, searchResults: [], quickEntries: QUICK_ENTRIES, popularArticles: [], tutorialGroups: []
  },
  onLoad() {
    topSafeArea.init(this)
    this.setData({
      popularArticles: POPULAR_IDS.map(getArticle).filter(Boolean),
      tutorialGroups: TUTORIAL_GROUPS.map(group => Object.assign({}, group, { articles: group.ids.map(getArticle).filter(Boolean) }))
    })
  },
  onShow() { if (this.getTabBar()) this.getTabBar().setData({ selected: 3 }) },
  onPageScroll(event) { topSafeArea.onScroll(this, event) },
  searchHelp(event) {
    const keyword = event.detail.value || ''
    const results = searchArticles(keyword)
    this.setData({ keyword, searching: Boolean(keyword.trim()), searchResults: results })
  },
  clearSearch() { this.setData({ keyword: '', searching: false, searchResults: [] }) },
  openArticle(event) {
    const id = event.currentTarget.dataset.id
    if (id && getArticle(id)) navigate('/pages/help-detail/index?articleId=' + encodeURIComponent(id))
  },
  openQuick(event) {
    const key = event.currentTarget.dataset.key
    if (key === 'feedback') {
      navigate('/pages/feedback/index')
      return
    }
    const title = CATEGORY_LABELS[key] || '帮助文章'
    navigate('/pages/help-list/index?category=' + encodeURIComponent(key) + '&title=' + encodeURIComponent(title))
  },
  openCategory(event) {
    const key = event.currentTarget.dataset.key
    const title = event.currentTarget.dataset.title || '帮助文章'
    const group = TUTORIAL_GROUPS.find(item => item.key === key)
    const query = group ? 'group=' + encodeURIComponent(key) : 'category=' + encodeURIComponent(key)
    navigate('/pages/help-list/index?' + query + '&title=' + encodeURIComponent(title))
  },
  openFeedback() { navigate('/pages/feedback/index') }
})

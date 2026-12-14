const createShareablePage = require('../../utils/share')
const { ARTICLES, CATEGORY_LABELS, TUTORIAL_GROUPS, getArticle, getArticlesByCategory } = require('../../utils/help-content')

function decodeQueryValue(value) {
  let result = String(value || '')
  for (let attempt = 0; attempt < 2 && /%[0-9a-f]{2}/i.test(result); attempt += 1) {
    try {
      const decoded = decodeURIComponent(result)
      if (decoded === result) break
      result = decoded
    } catch (error) {
      break
    }
  }
  return result
}

createShareablePage({
  data: { category: 'guide', pageTitle: '帮助文章', articles: [] },
  onLoad(options) {
    const category = String((options && options.category) || 'guide')
    const groupKey = String((options && options.group) || '')
    const pageTitle = decodeQueryValue((options && options.title) || CATEGORY_LABELS[category] || '帮助文章')
    const group = TUTORIAL_GROUPS.find(item => item.key === groupKey)
    const articles = group ? group.ids.map(getArticle).filter(Boolean) : (category === 'all' ? ARTICLES : getArticlesByCategory(category))
    this.setData({ category, pageTitle, articles })
  },
  openArticle(event) {
    const id = event.currentTarget.dataset.id
    if (id) wx.navigateTo({ url: '/pages/help-detail/index?articleId=' + encodeURIComponent(id) })
  },
  openFeedback() { wx.navigateTo({ url: '/pages/feedback/index' }) }
})

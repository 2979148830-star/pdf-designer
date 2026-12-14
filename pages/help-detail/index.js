const createShareablePage = require('../../utils/share')
const { CATEGORY_LABELS, getArticle } = require('../../utils/help-content')

createShareablePage({
  data: { article: { title: '', category: '', sections: [], tools: [] }, categoryLabel: '', updatedAt: '2026-09-11' },
  onLoad(options) {
    const article = getArticle(String((options && options.articleId) || ''))
    if (!article) {
      this.setData({ article: { title: '文章不存在', summary: '这篇帮助内容可能已经被移除。', sections: [], tools: [] }, categoryLabel: '帮助说明' })
      return
    }
    this.setData({ article, categoryLabel: CATEGORY_LABELS[article.category] || '帮助说明' })
  },
  onShareAppMessage() {
    return { title: (this.data.article.title || '帮助说明') + '｜万能PDF工具箱', path: '/pages/help-detail/index?articleId=' + encodeURIComponent(this.data.article.id || '') }
  },
  onShareTimeline() {
    return { title: this.data.article.title || '帮助说明', query: 'articleId=' + encodeURIComponent(this.data.article.id || '') }
  },
  openTool(event) {
    const path = event.currentTarget.dataset.path
    if (!path) return
    if (event.currentTarget.dataset.tab === 'true') wx.switchTab({ url: path })
    else wx.navigateTo({ url: path })
  },
})

const createShareablePage = require('../../utils/share')
const appearance = require('../../utils/appearance')
const themeImages = require('../../utils/theme-images')
const { TOOL_GROUPS } = require('../../utils/constants')
const { IMAGE_GROUPS } = require('../../utils/image-tools')
const STYLE_CATEGORIES = [
  { key: 'all', title: '全部' },
  { key: 'eastern', title: '东方艺术', tags: ['东方艺术'] },
  { key: 'western', title: '西方艺术', tags: ['西方艺术'] },
  { key: 'duo', title: '奶娃豆包', tags: ['搭子'] },
  { key: 'classics', title: '名画乱入', tags: ['名画'] },
  { key: 'absurd', title: '抽象脑洞', tags: ['脑洞'] },
  { key: 'simple', title: '简约', tags: ['简约'] },
  { key: 'cute', title: '萌宠趣味', tags: ['萌趣', '趣味', '动物'] },
  { key: 'nature', title: '风景旅行', tags: ['风景', '夏日', '治愈', '动漫'] },
  { key: 'dream', title: '梦幻科幻', tags: ['梦幻', '幻想', '潮酷'] },
  { key: 'art', title: '潮流艺术', tags: ['漫画', '潮趣', '抽象', '像素'] },
  { key: 'life', title: '生活清新', tags: ['清新', '复古', '甜酷'] }
]
const matchesCategory = (item, category) => category.key === 'all' || category.tags.includes(item.category)
const CARD_SECTIONS = [
  { key: 'home', title: '首页', allKey: 'all-home', items: appearance.HOME_CARD_TARGETS, groups: TOOL_GROUPS },
  { key: 'images', title: '图片处理页', allKey: 'all-images', items: appearance.IMAGE_CARD_TARGETS, groups: IMAGE_GROUPS }
]
const cardSection = key => CARD_SECTIONS.find(section => section.allKey === key || section.items.some(item => item.key === key)) || CARD_SECTIONS[0]
const selectedTargets = (kind, key) => {
  if (kind === 'pages') return appearance.PAGE_TARGETS.filter(item => key === 'all' || item.key === key)
  const section = cardSection(key)
  return section.items.filter(item => key === section.allKey || item.key === key)
}

createShareablePage({
  data: {
    kind: 'cards', targetKey: 'all-home', targets: [], targetSections: [], presets: [],
    categoryKey: 'all', categories: [], visiblePresets: [],
    selectedId: 'default', selectedName: '经典留白', targetTitle: '首页 · 全部卡片',
    preview: {}, previewTools: TOOL_GROUPS[0].tools.slice(0, 4), dirty: false
  },
  onLoad() { this.draft = appearance.read(); this.refreshView(); this.loadThemeImages() },
  loadThemeImages() {
    return themeImages.load(appearance.PRESETS.map(item => item.image)).then(() => {
      if (!this._pageDisposed) this.refreshView()
    })
  },
  retryThemeImages() { this.loadThemeImages() },
  onThemeImageError(event) {
    const item = appearance.PRESETS.find(preset => preset.id === event.currentTarget.dataset.id)
    if (!item) return
    themeImages.markFailed(item.image)
    this.refreshView()
  },
  refreshView() {
    const { kind, targetKey } = this.data
    const section = cardSection(targetKey)
    const targetSections = CARD_SECTIONS.map(item => ({
      key: item.key, title: item.title, allKey: item.allKey, active: section.key === item.key,
      targets: [{ key: item.allKey, title: '全部卡片' }].concat(item.items)
    }))
    const targets = kind === 'cards' ? targetSections.reduce((items, item) => items.concat(item.targets), [])
      : [{ key: 'all', title: '全部页面' }].concat(appearance.PAGE_TARGETS)
    const items = selectedTargets(kind, targetKey)
    const ids = items.map(item => this.draft[kind][item.key])
    const selectedId = ids.every(id => id === ids[0]) ? ids[0] : ''
    const representative = selectedId || ids[0]
    const group = section.groups.find(item => item.key === targetKey) || section.groups[0]
    const target = targets.find(item => item.key === targetKey)
    const category = STYLE_CATEGORIES.find(item => item.key === this.data.categoryKey) || STYLE_CATEGORIES[0]
    // The 319rpx-wide portrait fills a 426rpx image; the 170rpx thumbnail clips 256rpx.
    const presets = appearance.PRESETS.map(item => Object.assign({}, item, {
      displayImage: themeImages.previewSource(item.image),
      imageError: themeImages.failed(item.image),
      swatch: appearance.visual(item.id, kind).swatch,
      thumbnailStyle: typeof item.thumbnailY === 'number' ? 'position:absolute;height:426rpx;top:' + (-256 * item.thumbnailY / 100) + 'rpx;' : ''
    }))
    this.setData({
      targets, targetSections, selectedId,
      categories: STYLE_CATEGORIES.map(item => ({ key: item.key, title: item.title, count: presets.filter(preset => matchesCategory(preset, item)).length })),
      visiblePresets: presets.filter(item => matchesCategory(item, category)),
      targetTitle: kind === 'cards' ? section.title + ' · ' + target.title : target.title,
      selectedName: selectedId ? appearance.visual(selectedId, kind).name : '分别设置中',
      presets,
      preview: appearance.visual(representative, kind), previewTools: group.tools.slice(0, 4),
      previewTitle: kind === 'cards' ? (targetKey === section.allKey ? group.title : target.title) : (targetKey === 'all' ? '我的' : target.title)
    })
  },
  chooseCategory(event) {
    const key = event.currentTarget.dataset.key
    if (!STYLE_CATEGORIES.some(item => item.key === key)) return
    this.setData({ categoryKey: key })
    this.refreshView()
  },
  chooseKind(event) {
    const kind = event.currentTarget.dataset.kind
    if (kind !== 'cards' && kind !== 'pages') return
    this.setData({ kind, targetKey: kind === 'cards' ? 'all-home' : 'all' })
    this.refreshView()
  },
  chooseTarget(event) {
    const key = event.currentTarget.dataset.key
    if (!this.data.targets.some(item => item.key === key)) return
    this.setData({ targetKey: key }); this.refreshView()
  },
  choosePreset(event) {
    const id = event.currentTarget.dataset.id
    if (!appearance.PRESETS.some(item => item.id === id)) return
    const { kind, targetKey } = this.data
    selectedTargets(kind, targetKey).forEach(item => { this.draft[kind][item.key] = id })
    this.setData({ dirty: true })
    this.refreshView()
  },
  randomizeAppearance() {
    const presets = appearance.PRESETS.filter(item => item.id !== 'default')
    if (!presets.length) return
    ;[['cards', appearance.CARD_TARGETS], ['pages', appearance.PAGE_TARGETS]].forEach(([kind, targets]) => {
      targets.forEach(target => {
        const alternatives = presets.filter(item => item.id !== this.draft[kind][target.key])
        const choices = alternatives.length ? alternatives : presets
        this.draft[kind][target.key] = choices[Math.floor(Math.random() * choices.length)].id
      })
    })
    this.setData({ dirty: true })
    this.refreshView()
    wx.showToast({ title: '已随机搭配，请保存', icon: 'none' })
  },
  restoreDefault() {
    wx.showModal({ title: '恢复默认风格', content: '将全部卡片和页面恢复为经典风格，点击保存后生效。', success: result => {
      if (!result.confirm) return
      this.draft = appearance.normalize(null)
      this.setData({ dirty: true })
      this.refreshView()
    } })
  },
  saveAppearance() {
    try {
      this.draft = appearance.save(this.draft)
      this.setData({ dirty: false })
      wx.showToast({ title: '风格已保存', icon: 'success' })
    } catch (error) {
      wx.showToast({ title: '保存失败，请清理存储后重试', icon: 'none' })
    }
  },
  viewEffect() {
    if (this.data.dirty) {
      wx.showToast({ title: '请先保存当前设置', icon: 'none' })
      return
    }
    const key = this.data.kind === 'pages' && this.data.targetKey !== 'all'
      ? this.data.targetKey : cardSection(this.data.targetKey).key
    wx.switchTab({ url: '/pages/' + key + '/index' })
  }
})

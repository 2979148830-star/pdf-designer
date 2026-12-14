Component({
  data: {
    selected: 0,
    list: [
      { pagePath: '/pages/home/index', text: '首页' },
      { pagePath: '/pages/images/index', text: '图片' },
      { pagePath: '/pages/files/index', text: '文件' },
      { pagePath: '/pages/help/index', text: '帮助' },
      { pagePath: '/pages/profile/index', text: '我的' }
    ]
  },
  methods: {
    switchTab(event) {
      const data = event.currentTarget.dataset
      if (data.index === this.data.selected) return
      wx.switchTab({ url: data.path })
    }
  }
})

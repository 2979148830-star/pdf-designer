const createShareablePage = require('../../utils/share')
// Page entry is declared in app.json and must remain in dependency-analysis builds.
const { choosePdf } = require('../../utils/file')
const { submitTask } = require('../../utils/workflow')
const analytics = require('../../utils/analytics')

createShareablePage({
  data: {
    file: null, headerText: '', footerText: '', pageNumber: true, numberFormat: 'chinese', numberPreview: '第 1 页 / 共 1 页',
    headerAlign: 'center', footerAlign: 'center', fontSize: 11, color: '#5B6578', hasDecoration: true, loading: false, confirming: false,
    alignments: [{ key: 'left', label: '左对齐' }, { key: 'center', label: '居中' }, { key: 'right', label: '右对齐' }],
    numberFormats: [{ key: 'chinese', label: '第 1 页 / 共 N 页' }, { key: 'fraction', label: '1 / N' }, { key: 'number', label: '1' }],
    colors: [{ value: '#17233D', label: '深色' }, { value: '#5B6578', label: '灰色' }, { value: '#3B82F6', label: '蓝色' }, { value: '#7B3FF2', label: '紫色' }]
  },
  onPdfSelected() { this.updateState() },
  onPdfMetadata() { this.updateState() },
  async choose() {
    try {
      const files = await choosePdf(1)
      if (files[0].encrypted) { wx.showToast({ title: '暂不支持受密码保护的PDF', icon: 'none' }); return }
      this.setData({ file: files[0] }, () => this.updateState())
      analytics.track('file_select', { toolType: 'page-decoration', fileType: files[0].type, fileSize: files[0].size })
    } catch (error) {}
  },
  remove() { this.setData({ file: null }) },
  changeText(event) { this.setData({ [event.currentTarget.dataset.field]: event.detail.value }, () => this.updateState()) },
  selectOption(event) { this.setData({ [event.currentTarget.dataset.field]: event.currentTarget.dataset.value }, () => this.updateState()) },
  togglePageNumber(event) { this.setData({ pageNumber: event.detail.value }, () => this.updateState()) },
  changeFontSize(event) { this.setData({ fontSize: event.detail.value }) },
  selectColor(event) { this.setData({ color: event.currentTarget.dataset.color }) },
  updateState() {
    const total = this.data.file ? (this.data.file.pageCount || '…') : 1
    const previews = { chinese: `第 1 页 / 共 ${total} 页`, fraction: `1 / ${total}`, number: '1' }
    this.setData({ hasDecoration: Boolean(this.data.headerText.trim() || this.data.footerText.trim() || this.data.pageNumber), numberPreview: previews[this.data.numberFormat] || previews.chinese })
  },
  submit() {
    if (!this.data.file || !this.data.hasDecoration || this.data.loading || this.data.confirming) return
    this.setData({ confirming: true })
    wx.showModal({
      title: '确认添加页面信息',
      content: '当前页眉、页脚和页码设置将应用到全部页面，是否继续？',
      success: res => {
        if (!res.confirm) return
        submitTask(this, { toolKey: 'page-decoration', toolName: '页码页眉页脚', files: [this.data.file], params: { headerText: this.data.headerText, footerText: this.data.footerText, pageNumber: this.data.pageNumber, numberFormat: this.data.numberFormat, headerAlign: this.data.headerAlign, footerAlign: this.data.footerAlign, fontSize: this.data.fontSize, color: this.data.color } })
      },
      complete: () => this.setData({ confirming: false })
    })
  }
})

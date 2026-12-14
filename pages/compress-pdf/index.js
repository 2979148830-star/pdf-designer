const createShareablePage = require('../../utils/share')
const { choosePdf } = require('../../utils/file')
const { submitTask } = require('../../utils/workflow')
const analytics = require('../../utils/analytics')

function levelName(value) { return value < 30 ? '轻度压缩' : value < 70 ? '标准压缩' : '极限压缩' }

createShareablePage({
  data: { file: null, compression: 40, levelName: '标准压缩', loading: false },
  async choose() { try { const files = await choosePdf(1); this.setData({ file: files[0] }); analytics.track('file_select', { toolType: 'compress-pdf', fileType: files[0].type, fileSize: files[0].size }) } catch (error) {} },
  remove() { wx.showModal({ title: '删除文件', content: '确定移除当前 PDF 吗？', success: res => { if (res.confirm) { analytics.track('file_remove', { toolType: 'compress-pdf', fileType: this.data.file.type, fileSize: this.data.file.size }); this.setData({ file: null }) } } }) },
  changeLevel(event) { const value = event.detail.value; this.setData({ compression: value, levelName: levelName(value) }) },
  submit() { submitTask(this, { toolKey: 'compress-pdf', toolName: '压缩PDF', files: [this.data.file], params: { compression: this.data.compression } }) }
})

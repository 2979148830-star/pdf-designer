const createShareablePage = require('../../utils/share')
const { choosePdf } = require('../../utils/file')
const { submitTask } = require('../../utils/workflow')
const analytics = require('../../utils/analytics')
const MAX_FILES = 20

createShareablePage({
  data: { files: [], loading: false },
  async addFiles() {
    if (this.data.files.some(file => file.preparing)) return
    if (this.data.files.length >= MAX_FILES) {
      wx.showToast({ title: '最多添加20个PDF', icon: 'none' })
      return
    }
    try {
      const files = await choosePdf(Math.min(9, MAX_FILES - this.data.files.length))
      // The local files are already visible; replace their metadata without adding duplicates or changing order.
      this.setData({ files: this.data.files.map(item => {
        const prepared = files.find(file => file.selectionId === item.selectionId)
        return prepared ? Object.assign({}, item, prepared, { id: item.id }) : item
      }) })
      files.forEach(file => analytics.track('file_select', { toolType: 'pdf-merge', fileType: file.type, fileSize: file.size }))
    } catch (error) {}
  },
  remove(event) {
    const id = event.currentTarget.dataset.id
    const file = this.data.files.find(item => item.id === id)
    wx.showModal({ title: '删除文件', content: '确定从合并列表中移除该文件吗？', confirmColor: '#EF4444', success: res => { if (res.confirm) { analytics.track('file_remove', { toolType: 'pdf-merge', fileType: file.type, fileSize: file.size }); this.setData({ files: this.data.files.filter(item => item.id !== id) }) } } })
  },
  move(event) { this.moveAt(event.currentTarget.dataset.index, event.currentTarget.dataset.offset) },
  longSort(event) {
    const index = event.currentTarget.dataset.index
    wx.showActionSheet({ itemList: ['向前移动', '向后移动'], success: res => this.moveAt(index, res.tapIndex === 0 ? -1 : 1) })
  },
  moveAt(index, offset) {
    const target = Number(index) + Number(offset)
    if (target < 0 || target >= this.data.files.length) return
    const files = this.data.files.slice(); const temp = files[index]; files[index] = files[target]; files[target] = temp; this.setData({ files })
  },
  submit() { submitTask(this, { toolKey: 'pdf-merge', toolName: 'PDF合并', files: this.data.files, params: { order: this.data.files.map(item => item.name) } }) }
})

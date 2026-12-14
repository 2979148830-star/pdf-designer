const createShareablePage = require('../../utils/share')
const { submitTask } = require('../../utils/workflow')
createShareablePage({
  data: { orientation: 'auto', params: { orientation: 'auto' }, loading: false },
  chooseOptions() { wx.showActionSheet({ itemList: ['自动适配横竖方向', '统一为纵向 A4', '统一为横向 A4'], success: result => { const orientation = ['auto', 'portrait', 'landscape'][result.tapIndex]; this.setData({ orientation, params: { orientation } }) } }) }
})

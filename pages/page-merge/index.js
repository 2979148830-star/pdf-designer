const createShareablePage = require('../../utils/share')

createShareablePage({
  data: { layout: '2×1', params: { rows: 2, cols: 1 } },
  chooseLayout() {
    wx.showActionSheet({ itemList: ['1×2 横向', '2×1 纵向', '2×2 网格'], success: result => {
      const layouts = [{ label: '1×2', rows: 1, cols: 2 }, { label: '2×1', rows: 2, cols: 1 }, { label: '2×2', rows: 2, cols: 2 }]
      const selected = layouts[result.tapIndex]
      this.setData({ layout: selected.label, params: { rows: selected.rows, cols: selected.cols } })
    } })
  }
})

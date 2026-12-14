function openTaskResult(taskId) {
  const value = String(taskId || '')
  if (!value) return Promise.reject(new Error('缺少任务标识'))
  const url = '/pages/result/index?taskId=' + encodeURIComponent(value)
  return new Promise((resolve, reject) => {
    wx.navigateTo({
      url,
      success: resolve,
      fail() {
        wx.redirectTo({ url, success: resolve, fail: reject })
      }
    })
  })
}

function openTaskDetail(taskId) {
  const value = String(taskId || '')
  if (!value) return Promise.reject(new Error('缺少任务标识'))
  const url = '/pages/task-detail/index?taskId=' + encodeURIComponent(value)
  return new Promise((resolve, reject) => {
    wx.navigateTo({
      url,
      success: resolve,
      fail() {
        wx.redirectTo({ url, success: resolve, fail: reject })
      }
    })
  })
}

module.exports = { openTaskResult, openTaskDetail }

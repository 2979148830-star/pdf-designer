const APP_CONFIG = require('../config/app')
const api = require('./api')
const { getInstallationId } = require('./identity')

const eventQueue = []
const ALLOWED_EVENTS = [
  'app_launch', 'home_view', 'tool_click', 'file_select', 'file_remove',
  'task_submit', 'task_success', 'task_fail', 'result_preview', 'result_save',
  'result_share', 'ad_request', 'ad_load', 'ad_show', 'ad_close', 'ad_error',
  'reward_granted', 'feedback_submit'
]
const ALLOWED_PARAMS = ['toolType', 'taskId', 'fileType', 'fileSize', 'duration', 'status', 'adType', 'errorCode']

function sanitize(params) {
  const source = params || {}
  const result = {}
  ALLOWED_PARAMS.forEach(key => {
    if (source[key] !== undefined && source[key] !== null) result[key] = source[key]
  })
  return result
}

function track(eventName, params) {
  if (!APP_CONFIG.ENABLE_ANALYTICS || ALLOWED_EVENTS.indexOf(eventName) === -1) return
  const safeParams = sanitize(params)
  setTimeout(() => {
    const event = {
      eventName,
      params: safeParams,
      installationId: getInstallationId(),
      timestamp: Date.now()
    }
    eventQueue.push(event)
    if (eventQueue.length > 200) eventQueue.shift()
    if (!APP_CONFIG.MOCK_MODE) api.reportAnalytics(event).catch(() => {})
  }, 0)
}

function getLocalEvents() {
  return eventQueue.slice()
}

module.exports = { track, getLocalEvents, ALLOWED_EVENTS }

const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const tick = () => new Promise(resolve => setImmediate(resolve))
function loadPage(route, api, wx) {
  let definition
  vm.runInNewContext(fs.readFileSync('pages/' + route + '/index.js', 'utf8'), { wx, require(name) {
    if (name.endsWith('/share')) return value => { definition = value }
    if (name.endsWith('/api')) return api
    if (name.endsWith('/analytics')) return { track() {} }
    if (name.endsWith('/app')) return { VERSION: 'v3.0.3' }
    if (name.endsWith('/workflow')) return { submitTask() { api.tasks++ } }
    if (name.endsWith('/file')) return { chooseImages: async () => [{ name: 'test.png', path: '/local/test.png', type: 'png', size: 10 }] }
    throw Error(name)
  } })
  return Object.assign({}, definition, { data: JSON.parse(JSON.stringify(definition.data)), setData(data) { Object.assign(this.data, data) } })
}

async function feedbackChecks() {
  const store = new Map([['pdf-toolbox-feedback', [{ feedbackId: '#202610100001', type: '其他', description: 'old', contact: 'private', screenshots: ['base64'], screenshotCount: 1 }]]])
  const toasts = [], navigation = [], sent = []
  let reject = false
  const wx = {
    getStorageSync: key => store.get(key), setStorageSync: (key, value) => store.set(key, value),
    showToast: value => toasts.push(value), navigateTo: value => navigation.push(value),
  }
  const api = { async submitFeedback(payload) { sent.push(payload); if (reject) throw Error('内容含违规信息，请修改后重试'); return { feedbackId: payload.feedbackId } } }
  const page = loadPage('feedback', api, wx)
  page.onLoad()
  assert(!/private|base64|description|contact|screenshots/.test(JSON.stringify(store.get('pdf-toolbox-feedback'))))
  for (const text of ['短', '字'.repeat(2501)]) { page.data.description = text; await page.submit() }
  assert.equal(sent.length, 0)
  page.data.description = '删除页面后下载失败'
  reject = true
  await page.submit()
  assert.equal(navigation.length, 0)
  assert.equal(store.get('pdf-toolbox-feedback').length, 1)
  assert.equal(page.data.submitting, false)
  reject = false
  await page.submit()
  assert.deepEqual(Object.keys(sent.at(-1)).sort(), ['clientVersion', 'description', 'feedbackId', 'type'])
  assert.equal(navigation.length, 1)
  const record = store.get('pdf-toolbox-feedback')[0]
  assert.deepEqual(Object.keys(record).sort(), ['clientVersion', 'createdAt', 'feedbackId', 'submitted', 'type'])
  assert.equal(page.data.description, '')
  const markup = fs.readFileSync('pages/feedback/index.wxml', 'utf8')
  assert(!/field-label[^<]*>联系方式|value="\{\{contact\}\}"|添加截图|addScreenshots|onContactInput/.test(markup))
  assert.match(markup, /maxlength="2500"/)
  const success = loadPage('feedback-success', {}, wx)
  success.onLoad({ feedbackId: 'arbitrary user text' })
  assert.equal(success.data.feedbackId, '请返回反馈页查看')
  console.log('PASS: feedback validation, text-only payload, legacy receipt cleanup, rejected feedback stays unsaved, success receipt and no contact/screenshot fields')
}

async function imageChecks() {
  for (const mode of ['pass', 'missing', 'development_skip', 'rejected', 'late_rejected', 'raw_error']) {
    const toasts = []
    const api = { tasks: 0, MOCK_MODE: false, async ensureUploaded(file) {
      if (mode === 'raw_error') { const error = new Error('errcode=40001 trace_id=private'); error.code = 'CONTENT_SECURITY_UNAVAILABLE'; throw error }
      const contentSecurity = mode === 'missing' ? undefined : { status: mode === 'late_rejected' ? 'pass' : mode, reviewStatus: mode === 'late_rejected' ? 'rejected' : 'pending', traceId: 'private', errmsg: 'diagnostic detail' }
      return Object.assign({}, file, { fileId: 'id', contentSecurity })
    } }
    const page = loadPage('image-to-pdf', api, { showToast: value => toasts.push(value) })
    await page.addImages(); await tick()
    assert.equal(page.data.images.length, 1)
    assert.equal(page.data.checkingSafety, false)
    assert(!/private|errcode|errmsg|diagnostic/.test(JSON.stringify(page.data)))
    page.submit()
    assert.equal(api.tasks, mode === 'pass' ? 1 : 0, mode + ' conversion gate')
    if (mode === 'rejected') assert.match(page.data.safetyText, /内容含违规信息/)
    if (mode === 'missing' || mode === 'development_skip' || mode === 'raw_error') assert.match(page.data.safetyText, /暂时无法处理/)
    assert.equal(page.showSafetyResult, undefined)
  }
  assert(!/showSafetyResult|查看结果/.test(fs.readFileSync('pages/image-to-pdf/index.wxml', 'utf8')))
  const files = ['pages/content-safety/index.js', 'pages/content-safety/index.wxml', 'pages/image-to-pdf/index.js', 'pages/image-to-pdf/index.wxml']
  for (const file of files) assert(!/msgSecCheck|imgSecCheck|mediaCheckAsync|trace_id|errcode|errmsg/.test(fs.readFileSync(file, 'utf8')), file)
  console.log('PASS: explicit production pass required; missing/skipped/rejected/unavailable responses block conversion; API details never rendered')
}

async function apiErrorChecks() {
  const replies = [], source = fs.readFileSync('utils/api.js', 'utf8')
  const context = { module: { exports: {} }, setTimeout: callback => { callback() }, require(name) {
    if (name === '../config/app') return { CLOUD_MODE: false, MOCK_MODE: false, API_BASE_URL: 'http://test.invalid' }
    if (name === './identity') return { getInstallationId: () => 'test-owner' }
    if (name === './download-cache') return {}
    throw Error(name)
  }, wx: { getStorageSync: () => 'test-token', request(options) { options.success(replies.shift()) } } }
  vm.runInNewContext(source, context)
  const api = context.module.exports
  replies.push({ statusCode: 422, data: { success: false, error: { code: 'CONTENT_SECURITY_REJECTED', message: 'suggest=risky label=20002 trace_id=private' } } })
  await assert.rejects(api.submitFeedback({}), error => error.code === 'CONTENT_SECURITY_REJECTED' && /内容含违规信息/.test(error.message) && !/private|label/.test(error.message))
  replies.push({ statusCode: 200, data: { success: true, data: { registrationStatus: 'failed', errorCode: 'CONTENT_SECURITY_UNAVAILABLE', errorMessage: 'errcode=40001 trace_id=private' } } })
  await assert.rejects(api.waitForFileReady('test'), error => error.message === '暂时无法处理，请稍后重试')
  console.log('PASS: API errors and 200/failed registration polling suppress old backend diagnostic messages')
}

;(async () => { await feedbackChecks(); await imageChecks(); await apiErrorChecks() })().catch(error => { console.error(error); process.exitCode = 1 })

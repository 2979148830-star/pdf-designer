const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const path = require('node:path')
const root = path.resolve(__dirname, '..')
const tick = () => new Promise(resolve => setImmediate(resolve))

function harness(options = {}) {
  const ads = []
  const timers = new Map()
  let sequence = 0
  let modal
  const wx = {
    showToast() {},
    showModal(value) { modal = value },
    createRewardedVideoAd(config) {
      assert.equal(config.adUnitId, 'adunit-demo')
      const ad = {
        shows: 0, loads: 0, destroyed: false,
        onClose(fn) { this.close = fn }, onError(fn) { this.error = fn },
        offClose(fn) { assert.equal(fn, this.close); this.close = null },
        offError(fn) { assert.equal(fn, this.error); this.error = null },
        destroy() { this.destroyed = true },
        show() {
          this.shows++
          if (options.hang) return new Promise(() => {})
          if (options.fail || (options.retry && this.shows === 1)) {
            this.error({ errCode: 1004 })
            return Promise.reject(new Error('no fill'))
          }
          return Promise.resolve()
        },
        load() { this.loads++; return options.fail ? Promise.reject(new Error('no fill')) : Promise.resolve() }
      }
      ads.push(ad)
      return ad
    }
  }
  if (options.unsupported) delete wx.createRewardedVideoAd
  const sandbox = {
    module: { exports: {} }, wx, console: { error() {} },
    require() { return { enabled: !options.disabled, rewardVideoAd: 'adunit-demo' } },
    setTimeout(fn) { timers.set(++sequence, fn); return sequence },
    clearTimeout(id) { timers.delete(id) }
  }
  vm.runInNewContext(fs.readFileSync(path.join(root, 'utils/result-reward-ad.js'), 'utf8'), sandbox)
  const exports = sandbox.module.exports
  const gate = exports.createResultRewardAd()
  return { gate, exports, wx, ads, timers, confirm(value = true) { modal.success({ confirm: value }) } }
}

async function run() {
  for (const result of [{ isEnded: true }, { isEnded: false }, undefined, {}]) {
    const h = harness()
    let settled = false
    const pending = h.gate.request().then(value => { settled = true; return value })
    h.confirm()
    await tick()
    assert.equal(settled, false, 'show resolution must not unlock')
    assert.equal(h.timers.size, 0, 'no playback timer')
    assert.equal(await h.gate.request(), false, 'duplicate request denied')
    h.ads[0].close(result)
    assert.equal(await pending, Boolean(result && result.isEnded === true))
    const repeat = h.gate.request()
    h.confirm()
    await tick()
    assert.equal(h.ads[0].shows, 2, 'each open requires a new video')
    h.ads[0].close({ isEnded: true })
    assert.equal(await repeat, true)
    h.gate.destroy()
    assert.equal(h.ads[0].close, null)
    assert.equal(h.ads[0].destroyed, true)
  }
  {
    const h = harness({ retry: true })
    const pending = h.gate.request()
    h.confirm(); await tick()
    assert.equal(h.ads[0].shows, 2)
    assert.equal(h.ads[0].loads, 1)
    h.ads[0].close({ isEnded: true })
    assert.equal(await pending, true)
    h.gate.destroy()
  }
  for (const options of [{ fail: true }, { unsupported: true }, { hang: true }]) {
    const h = harness(options)
    const pending = h.gate.request()
    const rejected = assert.rejects(pending)
    h.confirm()
    if (options.hang) Array.from(h.timers.values()).forEach(fn => fn())
    await rejected
    h.gate.destroy()
  }
  {
    const h = harness()
    let pending = h.gate.request()
    h.confirm(false)
    assert.equal(await pending, false)
    assert.equal(h.ads[0].shows, 0)
    pending = h.gate.request()
    h.confirm(); await tick()
    const rejected = assert.rejects(pending, /广告播放失败/)
    h.ads[0].error({ errCode: 1000 })
    await rejected
    pending = h.gate.request()
    h.gate.destroy()
    h.confirm()
    assert.equal(await pending, false)
    assert.equal(await h.gate.request(), false)
  }
  {
    const h = harness({ disabled: true })
    assert.equal(await h.gate.request(), true)
    assert.equal(h.ads.length, 0)
  }

  // Exercise the actual page handlers with the real gate and stubbed WeChat APIs.
  for (const pageName of ['task-detail', 'result']) {
    for (const complete of [false, true, 'unload']) {
      const h = harness()
      let definition
      let downloads = 0
      let opens = 0
      const api = { async downloadToTemp() { downloads++; return { tempFilePath: '/result.pdf' } } }
      h.wx.openDocument = opts => { opens++; opts.success() }
      h.wx.showLoading = h.wx.hideLoading = () => {}
      const context = {
        wx: h.wx,
        require(name) {
          if (name.endsWith('/share')) return value => { definition = value }
          if (name.endsWith('/result-reward-ad')) return h.exports
          if (name.endsWith('/api')) return api
          if (name.endsWith('/saved-results')) return { find: () => null, taskFiles: () => [] }
          if (name.endsWith('/image-result')) return { isImage: () => false }
          return { track() {} }
        }
      }
      vm.runInNewContext(fs.readFileSync(path.join(root, 'pages', pageName, 'index.js'), 'utf8'), context)
      const page = Object.assign({}, definition, {
        data: Object.assign({}, definition.data, { taskId: 'task1', task: {}, files: [{ extension: 'pdf', canPreview: true }] }),
        setData(value) { Object.assign(this.data, value) },
        resultRewardAd: h.gate, clearPoll() {}
      })
      const method = pageName === 'result' ? 'openFile' : 'openOne'
      const event = { currentTarget: { dataset: { index: 0 } } }
      const pending = page[method](event)
      await page[method](event)
      h.confirm(); await tick()
      assert.equal(downloads, 0, 'no download before completion')
      assert.equal(opens, 0, 'no open before completion')
      if (complete === 'unload') page.onUnload()
      else h.ads[0].close({ isEnded: complete })
      await pending
      assert.equal(downloads, complete === true ? 1 : 0)
      assert.equal(opens, complete === true ? 1 : 0)
      if (complete !== 'unload') assert.equal(page.data.busyIndex, -1)
      h.gate.destroy()
    }
  }
  console.log('PASS: completion, cancellation, duplicate taps, retry, errors, timeout, cleanup, disabled ads, both page open flows')
}
run().catch(error => { console.error(error); process.exitCode = 1 })

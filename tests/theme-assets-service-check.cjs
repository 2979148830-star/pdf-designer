const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const dir = '../deploy/tencent-cloudbase/functions/themeAssets/'
const names = require(dir + 'themes.json')
const root = 'cloud://your-cloud-env.your-cloud-bucket/themes/'
const ids = names.map(name => root + name)
let requests = []
let fail = false
const server = { exports: {} }
const cloud = {
  DYNAMIC_CURRENT_ENV: 'current', init() {},
  async getTempFileURL({fileList}) {
    requests.push(fileList)
    if (fail) throw new Error('offline')
    return { fileList: fileList.map(({fileID}) => ({fileID, status: 0, tempFileURL: 'https://theme.test/' + fileID.split('/').pop()})) }
  }
}
vm.runInNewContext(fs.readFileSync(require.resolve(dir + 'index.js'), 'utf8'), {
  require: name => name === 'wx-server-sdk' ? cloud : names, exports: server.exports, Set, Array
})
;(async () => {
  for (let i = 0; i < ids.length; i += 50) {
    const result = await server.exports.main({fileList: ids.slice(i, i + 50)})
    assert.equal(result.code, 'SUCCESS')
    assert(result.fileList.every(item => item.status === 0))
  }
  assert.equal(requests.flat().length, 85)
  assert(requests.flat().every(item => item.maxAge === 600))
  const blocked = [root + '../uploads/user.pdf', root + 'private.png', root.replace('your-cloud-env', 'other-cloud-env') + names[0], root + '%2e%2e/user.pdf']
  const before = requests.length
  const result = await server.exports.main({fileList: blocked})
  assert(result.fileList.every(item => item.status === 1 && !item.tempFileURL))
  assert.equal(requests.length, before, 'never sign user documents or arbitrary paths')
  assert.equal((await server.exports.main({fileList: ids.slice(0, 51)})).code, 'INVALID_INPUT')
  assert.equal((await server.exports.main({fileList: [null]})).code, 'INVALID_INPUT')
  fail = true
  assert.equal((await server.exports.main({fileList: [ids[0]]})).code, 'STORAGE_REQUEST_FAILED')
  fail = false
  const client = {exports: {}}
  const calls = []
  vm.runInNewContext(fs.readFileSync(require.resolve('../utils/theme-images.js'), 'utf8'), {
    module: client, Map, Set, Promise, Date, console: {warn() {}},
    wx: {cloud: {
      callFunction: async args => { calls.push(args); return {result: await server.exports.main(args.data)} },
      getTempFileURL: async () => {throw new Error('client storage is private')}
    }}
  })
  await Promise.all([client.exports.load(ids), client.exports.load(ids)])
  assert.deepEqual(calls.map(call => call.data.fileList.length), [50, 35])
  assert(calls.every(call => call.name === 'themeAssets'))
  assert(ids.every(id => client.exports.source(id).startsWith('https://')))
  await client.exports.load(blocked)
  assert(blocked.every(id => client.exports.failed(id) && !client.exports.source(id)))
  console.log('PASS: all 85 assets, exact whitelist, private-document denial, batching, expiry and client/server contract')
})().catch(error => {console.error(error); process.exitCode = 1})

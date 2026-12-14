const fs = require('fs')
const path = require('path')
const vm = require('vm')
const assert = require('assert')
const root = path.resolve(__dirname, '..')
function load(relative, dependencies, globals) {
  const context = Object.assign({ module: { exports: {} }, console, setTimeout, clearTimeout, Date, Map, Promise,
    require: name => { if (['./pdf-selection', './pdf-validation'].includes(name)) return require(path.join(root, 'utils', name.slice(2))); if (!(name in dependencies)) throw new Error(relative + ': missing ' + name); return dependencies[name] }
  }, globals || {})
  vm.runInNewContext(fs.readFileSync(path.join(root, relative), 'utf8'), context, { filename: relative })
  return context.module.exports
}
function deferred() { let resolve, reject; const promise = new Promise((a,b) => { resolve=a; reject=b }); return { promise, resolve, reject } }
function page() { return { data: { loading: false }, _pageVisible: true, _pageDisposed: false, setData(data) { assert(!this._pageDisposed, 'update after unload'); Object.assign(this.data, data) } } }

async function workflowChecks() {
  let current, nav = 0, toast = 0, submissions = 0, config
  const pending = deferred()
  const module = load('utils/workflow.js', {
    './task': { submitTask: async options => { submissions++; config = options; return pending.promise } },
    './api': { ensureToolAvailable: async () => {} },
    './result-navigation': { openTaskDetail: async () => { nav++ } },
    './upload-progress': { begin: () => 'test', update() {}, clear() {} }
  }, { wx: { hideLoading() {}, showToast() { toast++ } }, getCurrentPages: () => [current] })
  current = page()
  const original = current
  const running = module.submitTask(original, { toolKey: 'image-resize', files: [{}] })
  await new Promise(resolve => setImmediate(resolve))
  assert(config)
  original._pageVisible = false
  current = page()
  config.onUploadProgress({ count: 1, progress: 100 })
  await config.onCreated({ id: 'remote-task' })
  original._pageDisposed = true
  config.onProcessing()
  pending.resolve({ id: 'remote-task' })
  assert.strictEqual((await running).id, 'remote-task')
  assert.strictEqual(nav, 0, 'background task must not navigate')
  assert.strictEqual(toast, 0)
  assert.strictEqual(submissions, 1)

  const preflight = load('utils/workflow.js', {
    './task': { submitTask: () => { throw Error('must not upload') } },
    './api': { ensureToolAvailable: async () => { throw Error('服务尚未就绪') } },
    './result-navigation': {}, './upload-progress': { begin: () => 'x', clear() {} }
  }, { wx: { hideLoading() {}, showToast() { toast++ } }, getCurrentPages: () => [current] })
  current = page()
  assert.strictEqual(await preflight.submitTask(current, { toolKey: 'image-cutout' }), null)
  assert.strictEqual(current.data.loading, false)
  assert.strictEqual(toast, 1)

  const navigationFailure = load('utils/workflow.js', {
    './task': { submitTask: async options => { await options.onCreated({ id: 'created' }); return { id: 'created' } } },
    './api': { ensureToolAvailable: async () => {} },
    './result-navigation': { openTaskDetail: async () => { throw Error('navigation failed') } },
    './upload-progress': { begin: () => 'x', clear() {} }
  }, { wx: { hideLoading() {}, showToast(options) { assert(options.title.includes('任务已创建')) } }, getCurrentPages: () => [current] })
  current = page()
  assert.strictEqual((await navigationFailure.submitTask(current, {})).id, 'created')
  console.log('WORKFLOW_PASS: background completion, unload, preflight, navigation failure')
}

async function pollingChecks() {
  let definition, timerId=0
  const timers = new Map()
  const pending = deferred()
  load('pages/task-detail/index.js', {
    '../../utils/share': options => { definition=options },
    '../../utils/api': { getTaskStatus: () => pending.promise },
    '../../utils/task': { getTasks: () => [], updateTaskSnapshot: (id, value) => value },
    '../../utils/analytics': {}, '../../utils/result-reward-ad': { isEnabled: () => false }, '../../utils/image-result': {}
  }, { setTimeout: fn => { timers.set(++timerId,fn); return timerId }, clearTimeout: id => timers.delete(id) })
  const subject = Object.assign(page(), definition)
  subject.data = Object.assign({}, definition.data, { taskId: 'test', task: { status: 'processing' } })
  const running = subject.refreshTask()
  subject._pageVisible = false
  subject.onHide()
  pending.resolve({ status: 'processing' })
  await running
  assert.strictEqual(timers.size, 0, 'response after hide must not resume polling')
  subject._pageVisible = true
  subject.onShow()
  assert.strictEqual(timers.size, 1)
  subject._pageDisposed = true
  subject.onUnload()
  subject.schedulePoll(1)
  assert.strictEqual(timers.size, 0)
  console.log('POLLING_PASS: hide during request, resume, unload')
}

async function cacheChecks() {
  const files = new Map(), dir='/user/result-cache'
  files.set('/user/saved-user.pdf', { size: 55 })
  files.set(dir + '/user-not-owned.pdf', { size: 55 })
  files.set(dir + '/result-' + (Date.now()-2*86400000) + '-old.pdf', { size: 100 })
  const manager = {
    mkdir: o => o.success({}),
    access: o => files.has(o.path) || o.path === dir ? o.success({}) : o.fail(Error('missing')),
    readdir: o => o.success({ files: [...files.keys()].filter(p => p.startsWith(dir+'/')).map(p=>p.slice(dir.length+1)) }),
    stat: o => files.has(o.path) ? o.success({ stats: { size: files.get(o.path).size } }) : o.fail(Error('missing')),
    unlink: o => { files.delete(o.filePath); o.success({}) },
    writeFile: o => { files.set(o.filePath, { size: o.data.byteLength || 1 }); o.success({}) }
  }
  const cache = load('utils/download-cache.js', {}, { wx: { env: { USER_DATA_PATH: '/user' }, getFileSystemManager: () => manager } })
  const first = await cache.write({ byteLength: 5 }, 'test.png')
  assert(files.has(first))
  assert(![...files.keys()].some(p=>p.includes('-old.pdf')))
  let count=0
  const pending=deferred()
  const a=cache.getOrDownload('test', async()=>{ count++; await pending.promise; return first })
  const b=cache.getOrDownload('test', async()=>{ count++; return first })
  pending.resolve()
  assert.strictEqual(await a,await b)
  assert.strictEqual(count,1)
  assert.strictEqual(await cache.getOrDownload('test',()=>{ throw Error('must reuse') }),first)
  files.delete(first) // wx.saveFile may move a temporary file out of this path.
  await cache.getOrDownload('test',async()=>{ count++; return cache.write({byteLength:5},'again.png') })
  assert.strictEqual(count,2)
  for(let i=0;i<25;i++) await cache.write({byteLength:5},'limit.png')
  assert([...files.keys()].filter(p=>p.includes('/result-cache/result-')).length<=20)
  await cache.write({byteLength:60*1024*1024},'large.pdf')
  await cache.write({byteLength:60*1024*1024},'large2.pdf')
  assert([...files.entries()].filter(([p])=>p.includes('/result-cache/result-')).reduce((sum,[p,f])=>sum+f.size,0)<=100*1024*1024)
  assert(files.has('/user/saved-user.pdf') && files.has(dir+'/user-not-owned.pdf'))
  console.log('CACHE_PASS: reuse, concurrent download, moved files, age/count/byte limits, ownership')
}

async function apiChecks() {
  function setup(health) {
    const storage=new Map([['pdf-toolbox-session-token','expired']])
    let healthCalls=0, binaryCalls=0
    const authHeaders=[]
    const api = load('utils/api.js', {
      '../config/app': { MOCK_MODE:false,CLOUD_MODE:true,CLOUD_ENV_ID:'test',CLOUD_SERVICE:'test' },
      './identity': { getInstallationId:()=> 'test-user' },
      './image-tools': { IMAGE_TOOLS: ['image-cutout','image-restore','image-resize'].map(key=>({key})) },
      './download-cache': { getOrDownload:(key,loader)=>loader(), write: async()=> '/temp/result.png' }
    }, { wx: {
      getStorageSync:k=>storage.get(k), setStorageSync:(k,v)=>storage.set(k,v),removeStorageSync:k=>storage.delete(k),
      login:o=>o.success({code:'test'}), cloud: { callContainer(o) {
        if(o.path==='/health') { healthCalls++; o.success({statusCode:200,data:{success:true,data:health}}) }
        else if(o.path==='/auth/session') o.success({statusCode:200,data:{success:true,data:{token:'fresh'}}})
        else { binaryCalls++;authHeaders.push(o.header.Authorization); o.success({statusCode:binaryCalls===1 ? 401 : 200,data:new ArrayBuffer(8)}) }
      } }
    } })
    return {api,healthCalls:()=>healthCalls,binaryCalls:()=>binaryCalls,authHeaders}
  }
  const old=setup({status:'ok'})
  await old.api.ensureToolAvailable('image-to-pdf',{})
  assert.strictEqual(old.healthCalls(),0)
  await assert.rejects(()=>old.api.ensureToolAvailable('image-resize',{}),/尚未就绪/)
  const ready=setup({imageToolCount:20,imageCutoutModelReady:true,imageColorizationModelReady:false})
  await ready.api.ensureToolAvailable('image-cutout',{})
  await ready.api.ensureToolAvailable('image-restore',{colorize:false})
  await assert.rejects(()=>ready.api.ensureToolAvailable('image-restore',{colorize:true}),/尚未就绪/)
  assert.strictEqual(ready.healthCalls(),1)
  const result=await ready.api.downloadToTemp({path:'/result',name:'result.png'})
  assert.strictEqual(result.tempFilePath,'/temp/result.png')
  assert.strictEqual(ready.binaryCalls(),2)
  assert.deepStrictEqual(ready.authHeaders,['Bearer expired','Bearer fresh'])
  console.log('API_PASS: old backend blocked before upload, existing PDF tools unaffected, model checks, session refresh')
}

function progressChecks() {
  const app={globalData:{}}
  const progress=load('utils/upload-progress.js',{}, {getApp:()=>app})
  const a=progress.begin('first'), b=progress.begin('second')
  progress.update(20,'first progress',a)
  assert.strictEqual(app.globalData.uploadProgress.stage,'second')
  progress.clear(a)
  assert.strictEqual(app.globalData.uploadProgress.stage,'second')
  progress.clear(b)
  assert.strictEqual(app.globalData.uploadProgress,null)
  console.log('UPLOAD_PROGRESS_PASS: one upload cannot clear another')
}

function progressComponentChecks() {
  let definition, timer=0, writes=0
  const active=new Set(), app={globalData:{uploadProgress:{active:true,progress:10,stage:'uploading'}}}
  load('components/bottom-action/index.js',{'../../utils/upload-progress': { currentForPage: () => app.globalData.uploadProgress }}, {
    Component: options=>{definition=options},getApp:()=>app,
    setInterval:()=>{active.add(++timer);return timer},clearInterval:id=>active.delete(id)
  })
  const subject=Object.assign({data:{uploadProgress:-1,uploadStage:'',preparationLocked:false},setData(data){writes++;Object.assign(this.data,data)}},definition.methods)
  definition.lifetimes.attached.call(subject)
  subject.syncUploadProgress();subject.syncUploadProgress()
  assert.strictEqual(writes,1)
  assert.strictEqual(active.size,1)
  definition.pageLifetimes.hide.call(subject)
  assert.strictEqual(active.size,0)
  definition.pageLifetimes.show.call(subject)
  assert.strictEqual(active.size,1)
  app.globalData.uploadProgress=null
  subject.syncUploadProgress()
  assert.strictEqual(subject.data.uploadProgress,-1)
  definition.lifetimes.detached.call(subject)
  assert.strictEqual(active.size,0)
  console.log('PROGRESS_COMPONENT_PASS: unchanged progress avoids setData, hidden/detached timers stopped')
}

function lifecycleChecks() {
  let definition, loads=0, shows=0, hides=0, unloads=0
  const share=load('utils/share.js',{
    './constants':{TOOL_GROUPS:[]},'./appearance':{applyToPage(){}},
    './unprocessed':{pendingForCurrentRoute:()=>null}
  },{Page:options=>{definition=options},wx:{}})
  share({onLoad(){loads++},onShow(){shows++},onHide(){hides++},onUnload(){unloads++}})
  const subject=Object.assign(page(),definition)
  subject.onLoad({});subject.onShow()
  assert.strictEqual(subject._pageVisible,true)
  subject.onHide()
  assert.strictEqual(subject._pageVisible,false)
  subject.onUnload()
  assert.strictEqual(subject._pageDisposed,true)
  assert.deepStrictEqual([loads,shows,hides,unloads],[1,1,1,1])
  console.log('PAGE_LIFECYCLE_PASS: shared hooks retain original callbacks and visibility flags')
}

async function taskChecks() {
  let storage=[{id:'local-pending',status:'pending',createdAt:Date.now()}, {id:'local-failed',status:'failed',createdAt:Date.now()},
    {id:'local-old',status:'failed',createdAt:Date.now()-2*86400000},{id:'remote-old',status:'success',createdAt:1}]
  let deletes=0
  const store=load('utils/task.js', {
    './api': {MOCK_MODE:false,getTaskList:async()=>[{id:'remote-new',status:'success',createdAt:Date.now()}],deleteTask:async()=>{deletes++}},
    './analytics': {}, './identity': {}, './unprocessed': {list:()=>[]}
  }, {wx:{getStorageSync:()=>storage,setStorageSync:(k,v)=>{storage=v}}})
  const listed=await store.listTasks()
  assert.deepStrictEqual(Array.from(listed,item=>item.id).sort(),['local-failed','local-pending','remote-new'])
  await store.deleteTask('local-failed')
  assert.strictEqual(deletes,0)
  assert(!storage.some(item=>item.id==='local-failed'))
  await store.deleteTask('remote-old')
  assert.strictEqual(deletes,1)
  console.log('TASK_LIST_PASS: uploads/creation failures visible, expired local records excluded, local delete')
}

async function main() {
  await workflowChecks();await pollingChecks();await cacheChecks();await apiChecks();progressChecks();progressComponentChecks();lifecycleChecks();await taskChecks()
  console.log('FRONTEND_REGRESSIONS_OK (mocked WeChat APIs; no real device or cloud)')
}
main().catch(error=>{console.error(error);process.exitCode=1})

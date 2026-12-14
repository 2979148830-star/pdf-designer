const assert = require('node:assert/strict'), fs = require('node:fs'), vm = require('node:vm')
const { IMAGE_TOOLS } = require('../utils/image-tools')
let definition, selected = [], infos = [], tasks = 0
const tick = () => new Promise(resolve => setImmediate(resolve))
const picture = name => ({ name, path: '/local/' + name, size: 8000000, sizeText:'7.63MB', type:'jpg' })
const wx = { getImageInfo(options) { infos.push(options) }, showToast() {} }
vm.runInNewContext(fs.readFileSync('pages/image-editor/index.js','utf8'), { wx, require(name) {
  if(name.endsWith('/share')) return options => definition = options
  if(name.endsWith('/image-tools')) return { IMAGE_TOOLS }
  if(name.endsWith('/file')) return { chooseImages: async count=>selected.slice(0,count), chooseDocument: async options=>selected.slice(0,options.count) }
  if(name.endsWith('/workflow')) return { submitTask() { tasks++ } }
  if(name.endsWith('/unprocessed')) return {}
  throw new Error(name)
} })
function editor(tool) { return { ...definition, data: JSON.parse(JSON.stringify({...definition.data,tool,params:tool.fields.reduce((all,item)=>({...all,[item.key]:item.value}),{})})), setData(data,callback) { Object.assign(this.data,data); if(callback) callback() }, syncPreview() {}, drawPaint() {}, measureStage() {} } }
const event = source=>({currentTarget:{dataset:{source}}})
;(async()=>{
  for(const tool of IMAGE_TOOLS) {
    const page=editor(tool); selected=[picture(tool.key+'.jpg')]; const start=infos.length
    const picking=page.pickFiles(event('album')); await tick()
    assert.equal(page.data.files.length,1,tool.key)
    assert.equal(page.data.activeFile.path,selected[0].path,tool.key+' displays local preview before dimension lookup')
    assert.equal(page.data.activeFile.metadataPending,true)
    assert(Number.isFinite(page.data.stageWidth)&&Number.isFinite(page.data.stageHeight))
    await page.submit(); assert.equal(tasks,0,'submission waits for dimension validation')
    infos[start].success({width:1200,height:1600})
    await picking
    assert.equal(page.data.activeFile.width,1200)
    assert.equal(page.data.activeFile.metadataPending,false)
    assert.equal(page.data.picking,false)
  }
  const page=editor(IMAGE_TOOLS.find(tool=>tool.key==='image-compress'))
  selected=Array.from({length:9},(_,i)=>picture('batch-'+i+'.jpg'))
  const start=infos.length, batch=page.pickFiles(event('chat')); await tick()
  assert.equal(page.data.files.length,9,'entire batch visible immediately')
  assert.equal(infos.length-start,9,'dimension requests start in parallel')
  page.setData({crop:{x:.1,y:.2,width:.5,height:.6},regions:[{x:.2,y:.2,width:.1,height:.1}]})
  page.removeFile({currentTarget:{dataset:{index:8}}})
  infos[start].success({width:1600,height:1200}); await tick()
  assert.equal(page.data.activeFile.metadataPending,false,'first picture becomes ready before the remaining batch')
  assert.equal(page.data.crop.x,.1,'metadata refresh preserves editing state')
  infos[start+1].success({width:6000,height:5000})
  for(let i=2;i<9;i++) infos[start+i].success({width:800,height:600})
  await batch
  assert.equal(page.data.files.length,7,'invalid and removed pictures are not restored by late metadata')
  assert(page.data.files.every(file=>!file.metadataPending))
  assert.match(page.data.error,/2500万/)
  const late=editor(IMAGE_TOOLS[0]); selected=[picture('unload.jpg')]
  const pending=late.pickFiles(event('album')); await tick(); const before=JSON.stringify(late.data)
  late.onUnload(); infos.at(-1).success({width:800,height:600}); await pending
  assert.equal(JSON.stringify(late.data),before,'disposed page ignores dimension completion')
  console.log('PASS: all 20 image tools show local previews immediately; batch metadata loads in parallel; partial readiness, editing-state preservation, validation, removal and unload are safe')
})().catch(error=>{console.error(error);process.exitCode=1})

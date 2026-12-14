const fs = require('fs')
const path = require('path')
const vm = require('vm')
const cp = require('child_process')
const root = path.resolve(__dirname, '..')
const dirs = ['pages', 'components', 'custom-tab-bar', 'utils', 'config', 'behaviors']
function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(item => item.isDirectory() ? walk(path.join(dir, item.name)) : [path.join(dir, item.name)])
}
const files = dirs.flatMap(dir => walk(path.join(root, dir))).concat(['app.js', 'app.json', 'project.config.json', 'sitemap.json'].map(p => path.join(root, p)))
let js = 0, json = 0
for (const file of files) {
  const source = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')
  if (file.endsWith('.js')) { new vm.Script(source, { filename: file }); js++ }
  if (file.endsWith('.json')) { JSON.parse(source); json++ }
}
const app = JSON.parse(fs.readFileSync(path.join(root, 'app.json'), 'utf8'))
const assert = require('assert')
const pages = new Set(app.pages)
assert.strictEqual(app.tabBar.list.length, 5)
for (const route of app.pages) {
  for (const ext of ['js', 'json', 'wxml', 'wxss']) assert(fs.existsSync(path.join(root, route + '.' + ext)), route + '.' + ext)
}
for (const file of files.filter(f => f.endsWith('.wxml'))) {
  const markup = fs.readFileSync(file, 'utf8')
  const scriptPath = file.replace(/\.wxml$/, '.js')
  const script = fs.readFileSync(scriptPath, 'utf8')
  for (const match of markup.matchAll(/\b(?:bind|catch)(?::)?[\w-]+="([A-Za-z_$][\w$]*)"/g)) {
    assert(new RegExp('\\b' + match[1] + '\\s*\\(').test(script), path.relative(root, file) + ': ' + match[1])
  }
  for (const match of markup.matchAll(/(?:src|icon|imageUrl)="(\/assets\/[^"{}]+)"/g)) {
    assert(fs.existsSync(path.join(root, match[1])), match[1])
  }
}
for (const file of files.filter(f => f.endsWith('.json') && !f.endsWith('project.config.json'))) {
  const config = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''))
  for (const component of Object.values(config.usingComponents || {})) {
    const location = component.startsWith('/') ? path.join(root, component) : path.resolve(path.dirname(file), component)
    assert(fs.existsSync(location + '.json'), component)
  }
}
const toolGroups = require(path.join(root, 'utils/constants')).TOOL_GROUPS
const imageTools = require(path.join(root, 'utils/image-tools')).IMAGE_TOOLS
for (const tool of toolGroups.flatMap(group => group.tools).concat(imageTools)) {
  assert(pages.has(tool.path.split('?')[0].slice(1)), tool.path)
  assert(fs.existsSync(path.join(root, tool.icon)), tool.icon)
}
// Compile every page and component with the installed WeChat compilers.
const compilerDir = process.env.WECHAT_COMPILER_DIR || 'C:/Program Files (x86)/Tencent/微信web开发者工具/code/package.nw/node_modules/wcc-exec'
const compilerOutput = path.join(root, 'output/verification-20261010')
fs.mkdirSync(compilerOutput, { recursive: true })
for (const [extension, binary, output] of [
  ['.wxml', 'wcc.exe', 'all-wxml.js'], ['.wxss', 'wcsc.exe', 'all-wxss.js']
]) {
  const inputs = files.filter(f => f.endsWith(extension)).map(f => path.relative(root, f).replace(/\\/g, '/'))
  if (extension === '.wxss') inputs.push('app.wxss')
  const result = cp.spawnSync(path.join(compilerDir, binary), ['-o', path.join(compilerOutput, output), ...inputs], { cwd: root, encoding: 'utf8', maxBuffer: 10 * 1024 * 1024 })
  assert.strictEqual(result.status, 0, binary + ': ' + result.stderr + result.stdout)
  assert(fs.statSync(path.join(compilerOutput, output)).size > 0)
  console.log(binary, 'PASS', inputs.length, 'files')
}
console.log('FRONTEND_STRUCTURE_OK', js, 'JS,', json, 'JSON,', app.pages.length, 'pages,', toolGroups.reduce((n,g)=>n+g.tools.length,0)+imageTools.length, 'tools')

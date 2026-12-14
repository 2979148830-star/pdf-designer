const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const root = path.resolve(__dirname, '..')
let storage = {}
let storageError = false
global.wx = {
  getStorageSync(key) { return storage[key] },
  setStorageSync(key, value) { if (storageError) throw new Error('quota'); storage[key] = JSON.parse(JSON.stringify(value)) }
}
const appearance = require('../utils/appearance')
const pdfGroups = require('../utils/constants').TOOL_GROUPS
const imageGroups = require('../utils/image-tools').IMAGE_GROUPS
assert.equal(appearance.CARD_TARGETS.length, 2 + pdfGroups.length + imageGroups.length)
assert.equal(appearance.normalize({ cards: { recent: 'kitten' } }).cards['image-recent'], 'kitten', 'existing shared recent theme is preserved for the image page')
assert(appearance.PAGE_TARGETS.some(target => target.key === 'home'))
assert(appearance.PAGE_TARGETS.some(target => target.key === 'images'))
assert.equal(appearance.PRESETS.length, 86)
assert.equal(new Set(appearance.PRESETS.map(item => item.id)).size, appearance.PRESETS.length, 'preset IDs are unique')
assert.equal(appearance.STARTER_THEME_SETS.length, 6)
const presetIds = new Set(appearance.PRESETS.map(item => item.id))
for (const themeSet of appearance.STARTER_THEME_SETS) {
  assert(presetIds.has(themeSet.home), themeSet.home)
  assert(themeSet.cards.length > 0)
  themeSet.cards.forEach(id => assert(presetIds.has(id), id))
}
for (const preset of appearance.PRESETS) {
  if (preset.image) {
    assert(preset.image.startsWith(appearance.THEME_CLOUD_ROOT), preset.image)
    assert(fs.existsSync(path.join(root, 'assets/theme-previews', preset.image.split('/').pop().replace(/\.png$/, '.jpg'))), preset.image)
  }
}
let firstHome
appearance.applyToPage({ route: 'pages/home/index', setData(value) { firstHome = value } })
assert.equal(firstHome.pageTheme.active, true, 'first home visit receives a non-white starter theme')
assert(Object.values(firstHome.cardThemes).every(item => item.active), 'first home visit styles every home card')
assert.equal(storage.pdf_toolbox_appearance_v1.version, 2, 'starter theme is persisted')
const initialHomeStyle = JSON.stringify(storage.pdf_toolbox_appearance_v1)
appearance.applyToPage({ route: 'pages/home/index', setData() {} })
assert.equal(JSON.stringify(storage.pdf_toolbox_appearance_v1), initialHomeStyle, 'starter theme is not rerolled on later home visits')
storage = { pdf_toolbox_appearance_v1: appearance.normalize(null) }
let restoredHome
appearance.applyToPage({ route: 'pages/home/index', setData(value) { restoredHome = value } })
assert.equal(restoredHome.pageTheme.active, false, 'explicit classic style remains available')
storage = {}
const original = appearance.read()
assert(Object.values(original.cards).every(value => value === 'default'))
original.cards.convert = 'kitten'
original.pages.profile = 'mist'
appearance.save(original)
delete require.cache[require.resolve('../utils/appearance')]
const reopened = require('../utils/appearance')
assert.equal(reopened.read().cards.convert, 'kitten')
assert.equal(reopened.read().pages.profile, 'mist')
assert.equal(reopened.read().cards.pdf, 'default')
let displayed
reopened.applyToPage({ route: 'pages/home/index', setData(value) { displayed = value } })
assert.equal(displayed.cardThemes.convert.image, appearance.THEME_CLOUD_ROOT + 'meadow-kitten.jpg')
assert.equal(displayed.pageTheme.active, false)
reopened.applyToPage({ route: 'pages/profile/index', setData(value) { displayed = value } })
assert.equal(displayed.pageTheme.image, appearance.THEME_CLOUD_ROOT + 'misty-lake.jpg')
assert.equal(reopened.normalize({ pages: { home: 'bad-id' }, cards: null }).pages.home, 'default')

let definition
let lastToast
let navigated
const wxMock = Object.assign({}, global.wx, {
  showToast(value) { lastToast = value.title },
  switchTab(value) { navigated = value.url },
  showModal(value) { value.success({ confirm: true }) }
})
vm.runInNewContext(fs.readFileSync(path.join(root, 'pages/appearance/index.js'), 'utf8'), {
  wx: wxMock,
  require(name) {
    if (name.endsWith('/share')) return options => { definition = options }
    return require(path.join(root, 'utils', name.split('/').pop()))
  }
})
const page = Object.assign({}, definition, {
  data: { ...definition.data },
  setData(value) { Object.assign(this.data, value) }
})
const event = value => ({ currentTarget: { dataset: value } })
page.onLoad()
assert.equal(page.data.visiblePresets.length, 86)
const beforeFilter = JSON.stringify(page.draft)
const categorizedIds = []
for (const category of page.data.categories.filter(item => item.key !== 'all')) {
  page.chooseCategory(event({ key: category.key }))
  assert.equal(page.data.visiblePresets.length, category.count)
  categorizedIds.push(...page.data.visiblePresets.map(item => item.id))
}
assert.equal(categorizedIds.length, 86)
assert.equal(new Set(categorizedIds).size, 86, 'every preset has exactly one category')
for (const [key, count] of [['duo', 8], ['classics', 12], ['absurd', 4], ['eastern', 7], ['western', 21]]) {
  page.chooseCategory(event({ key }))
  assert.equal(page.data.visiblePresets.length, count)
  assert(page.data.visiblePresets.every(item => item.image.endsWith('.png')), 'new artwork uses original PNG files')
}
assert.equal(reopened.normalize({ pages: { home: 'meme-mona' }, cards: { convert: 'duo-swing' } }).pages.home, 'meme-mona')
assert.equal(reopened.visual('duo-swing', 'cards').image, appearance.THEME_CLOUD_ROOT + 'duo-swing.png')
assert.equal(JSON.stringify(page.draft), beforeFilter, 'filter does not alter chosen styles')
assert.equal(page.data.dirty, false)
page.chooseCategory(event({ key: 'cute' }))
assert(page.data.visiblePresets.some(item => item.id === 'nailoong'))
page.chooseCategory(event({ key: 'all' }))
console.log('PASS: category coverage, counts, filtering and selection isolation')
assert.equal(page.data.selectedId, '', 'mixed individual settings have no false all-selection')
page.choosePreset(event({ id: 'starlight' }))
assert(appearance.HOME_CARD_TARGETS.every(item => page.draft.cards[item.key] === 'starlight'))
assert(appearance.IMAGE_CARD_TARGETS.every(item => page.draft.cards[item.key] === 'default'), 'home bulk selection leaves image cards unchanged')
page.chooseTarget(event({ key: 'all-images' }))
assert.equal(page.data.previewTitle, imageGroups[0].title)
page.choosePreset(event({ id: 'sunset' }))
assert(appearance.IMAGE_CARD_TARGETS.every(item => page.draft.cards[item.key] === 'sunset'))
assert(appearance.HOME_CARD_TARGETS.every(item => page.draft.cards[item.key] === 'starlight'), 'image bulk selection leaves home cards unchanged')
page.chooseTarget(event({ key: 'image-recent' }))
page.choosePreset(event({ id: 'kitten' }))
assert.equal(page.draft.cards.recent, 'starlight', 'recent card themes are independent')
page.saveAppearance()
page.viewEffect()
assert.equal(navigated, '/pages/images/index', 'image recent preview goes to the image page')
page.chooseTarget(event({ key: 'all-home' }))
page.choosePreset(event({ id: 'mist' }))
navigated = undefined
assert.equal(reopened.read().cards.convert, 'starlight', 'draft does not leak into storage')
page.viewEffect()
assert.equal(navigated, undefined, 'unsaved settings cannot pretend applied')
page.chooseKind(event({ kind: 'pages' }))
page.chooseTarget(event({ key: 'help' }))
page.choosePreset(event({ id: 'sunset' }))
page.saveAppearance()
assert.equal(reopened.read().pages.help, 'sunset')
assert.equal(reopened.read().pages.profile, 'mist')
page.viewEffect()
assert.equal(navigated, '/pages/help/index')
page.chooseKind(event({ kind: 'cards' }))
page.chooseTarget(event({ key: 'image-smart' }))
page.choosePreset(event({ id: 'art-qi-lotus' }))
page.saveAppearance()
page.viewEffect()
assert.equal(navigated, '/pages/images/index')
page.chooseKind(event({ kind: 'pages' }))
page.chooseTarget(event({ key: 'images' }))
page.choosePreset(event({ id: 'art-vangogh-night' }))
page.saveAppearance()
reopened.applyToPage({ route: 'pages/images/index', setData(value) { displayed = value } })
assert.equal(displayed.pageTheme.image, appearance.THEME_CLOUD_ROOT + 'art-vangogh-night.png')
assert.equal(displayed.cardThemes['image-smart'].id, 'art-qi-lotus')
page.chooseTarget(event({ key: 'help' }))
storageError = true
page.choosePreset(event({ id: 'kitten' }))
page.saveAppearance()
assert.equal(page.data.dirty, true)
assert.match(lastToast, /保存失败/)
assert.equal(reopened.read().pages.help, 'sunset')
storageError = false
page.restoreDefault()
page.saveAppearance()
assert(Object.values(reopened.read().cards).every(id => id === 'default'))
assert(Object.values(reopened.read().pages).every(id => id === 'default'))
const config = JSON.parse(fs.readFileSync(path.join(root, 'app.json'), 'utf8'))
const savedBeforeRandom = JSON.stringify(reopened.read())
page.randomizeAppearance()
assert.equal(page.data.dirty, true)
assert.equal(JSON.stringify(reopened.read()), savedBeforeRandom, 'random draft is not saved prematurely')
const firstRandom = JSON.parse(JSON.stringify(page.draft))
page.randomizeAppearance()
for (const kind of ['cards', 'pages']) {
  for (const key of Object.keys(page.draft[kind])) {
    const id = page.draft[kind][key]
    assert(id !== 'default' && appearance.PRESETS.some(item => item.id === id))
    assert.notEqual(id, firstRandom[kind][key], 'repeat randomization changes each target')
  }
}
page.saveAppearance()
assert.equal(JSON.stringify(reopened.read()), JSON.stringify(page.draft))
console.log('PASS: randomize all targets, repeat randomization, draft isolation and save')
assert(config.pages.includes('pages/appearance/index'))
const projectConfig = JSON.parse(fs.readFileSync(path.join(root, 'project.config.json'), 'utf8'))
for (const folder of ['assets/themes', 'output']) assert(projectConfig.packOptions.ignore.some(item => item.type === 'folder' && item.value === folder), folder + ' stays outside the code package')
console.log('PASS: ' + appearance.CARD_TARGETS.length + ' card targets, ' + appearance.PAGE_TARGETS.length + ' pages, 86 presets, original assets excluded from package, restart persistence, draft isolation, bulk/individual settings, refresh, reset, storage failure')

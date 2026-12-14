const assert = require('node:assert/strict')
let stored
global.wx = {
  getStorageSync() { return stored },
  setStorageSync(key, value) { stored = JSON.parse(JSON.stringify(value)) }
}
const appearance = require('../utils/appearance')
const { IMAGE_GROUPS } = require('../utils/image-tools')
const apply = route => {
  let displayed
  appearance.applyToPage({ route, setData(value) { displayed = value } })
  return displayed
}
const assertImagesStyled = value => {
  assert(value.pageTheme.active)
  assert(value.cardThemes['image-recent'].active)
  for (const group of IMAGE_GROUPS) assert(value.cardThemes[group.key].active, group.key)
}
assertImagesStyled(apply('pages/images/index'))
assert(apply('pages/home/index').pageTheme.active, 'entering images first keeps home initialized')
const first = JSON.stringify(stored)
apply('pages/images/index')
assert.equal(JSON.stringify(stored), first, 'revisits keep the initial combination')
delete require.cache[require.resolve('../utils/appearance')]
const reopened = require('../utils/appearance')
assert.equal(reopened.read().pages.images, JSON.parse(first).pages.images, 'restart keeps the initial image background')

// Migrate an old automatic home theme, preserving existing individual choices.
stored = appearance.normalize(null)
delete stored.imageStarterInitialized
stored.pages.home = 'sunset'
stored.cards.convert = 'kitten'
stored.cards['image-smart'] = 'art-qi-lotus'
assertImagesStyled(apply('pages/images/index'))
assert.equal(stored.pages.home, 'sunset')
assert.equal(stored.cards.convert, 'kitten')
assert.equal(stored.cards['image-smart'], 'art-qi-lotus')
assert.equal(stored.cards.recent, 'default', 'image starter migration leaves the home recent card unchanged')
const migrated = JSON.stringify(stored)
apply('pages/images/index')
assert.equal(JSON.stringify(stored), migrated)

// A manually saved white background remains an intentional style choice.
const manual = appearance.read()
manual.pages.images = 'default'
manual.cards['image-basic'] = 'default'
appearance.save(manual)
assert.equal(apply('pages/images/index').pageTheme.active, false)
assert.equal(stored.cards['image-basic'], 'default')
const classic = appearance.normalize(null)
delete classic.imageStarterInitialized
stored = classic
assert.equal(apply('pages/images/index').pageTheme.active, false, 'previously restored classic layout remains classic')

stored = appearance.normalize(null)
delete stored.imageStarterInitialized
stored.pages.images = 'art-monet-lilies'
const prior = JSON.stringify(stored.pages)
apply('pages/images/index')
assert.equal(JSON.stringify(stored.pages), prior, 'existing custom page is not replaced')
console.log('PASS: first entry, four image groups, recent, restart persistence, old-user migration and manual/classic choice preservation')

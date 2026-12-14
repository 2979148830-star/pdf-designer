const preview = require('../../utils/page-preview')
Component({
  properties: {
    src: { type: String, value: '' },
    mode: { type: String, value: 'aspectFit' },
    rotation: { type: Number, value: 0 },
    lazy: { type: Boolean, value: false }
  },
  data: { imagePath: '', loading: false, failed: false },
  observers: { 'src': function () { if (this._attached) this.prepare() } },
  lifetimes: {
    attached() { this._attached = true; this.prepare() },
    detached() { this._attached = false; this._generation = (this._generation || 0) + 1; if (this._observer) { this._observer.disconnect(); this._observer = null } }
  },
  methods: {
    prepare() {
      this._generation = (this._generation || 0) + 1
      if (this._observer) { this._observer.disconnect(); this._observer = null }
      this.setData({ imagePath: '', failed: false, loading: Boolean(this.data.src) })
      this.triggerEvent('ready', { ready: false, source: this.data.src })
      if (!this.data.src) return
      if (this.data.lazy && typeof this.createIntersectionObserver === 'function') {
        const generation = this._generation
        const observer = this._observer = this.createIntersectionObserver()
        observer.relativeToViewport({ top: 200, bottom: 300 }).observe('.preview', result => {
          if (result.intersectionRatio > 0 && this._attached && generation === this._generation && this._observer === observer) {
            observer.disconnect(); this._observer = null
            this.load()
          }
        })
      } else this.load()
    },
    async load() {
      const generation = this._generation
      const source = this.data.src
      this.setData({ loading: true, failed: false })
      try {
        const imagePath = await preview.load(source)
        if (!this._attached || generation !== this._generation) return
        this.setData({ imagePath, loading: false })
      } catch (error) {
        if (this._attached && generation === this._generation) this.setData({ loading: false, failed: true })
      }
    },
    loaded(event) { if (event.currentTarget.dataset.source === this.data.imagePath) this.triggerEvent('ready', { ready: true, source: this.data.src }) },
    failed(event) { if (event.currentTarget.dataset.source !== this.data.imagePath) return; this.setData({ failed: true, loading: false, imagePath: '' }); this.triggerEvent('ready', { ready: false, source: this.data.src }) },
    retry() { if (this.data.failed) this.load() }
  }
})

Component({
  properties: {
    page: { type: Object, value: {} },
    selected: { type: Boolean, value: false },
    splitAfter: { type: Boolean, value: false },
    selectable: { type: Boolean, value: false }
  },
  methods: {
    tap() { this.triggerEvent('select', this.data.page) },
    longpress() { this.triggerEvent('longpress', this.data.page) }
  }
})

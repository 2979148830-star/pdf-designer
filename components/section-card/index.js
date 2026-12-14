Component({
  properties: { group: { type: Object, value: {} }, backgroundTheme: { type: Object, value: {} } },
  methods: {
    handleSelect(event) { this.triggerEvent('select', event.detail) }
  }
})

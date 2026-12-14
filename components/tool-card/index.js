Component({
  properties: {
    tool: { type: Object, value: {} },
    color: { type: String, value: 'blue' }
  },
  methods: {
    handleTap() { this.triggerEvent('select', this.data.tool) }
  }
})

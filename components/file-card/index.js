const { previewFile } = require('../../utils/file')

Component({
  properties: {
    file: { type: Object, value: null },
    pages: { type: Number, value: 0 },
    replaceable: { type: Boolean, value: false }
  },
  methods: {
    preview() { previewFile(this.data.file) },
    remove() { this.triggerEvent('remove', this.data.file) },
    replace() { this.triggerEvent('replace') }
  }
})

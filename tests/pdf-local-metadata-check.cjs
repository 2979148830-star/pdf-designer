const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const { performance } = require('node:perf_hooks')
const { PDFDocument, PDFName } = require('pdf-lib')
const { countPdfPages } = require('../utils/vendor/pdf-page-count')

function plainPdf(pageCount, extra = '') {
  const kids = Array.from({ length: pageCount }, (_, i) => (i + 3) + ' 0 R').join(' ')
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Count ' + pageCount + ' /Kids [' + kids + '] >>',
    ...Array.from({ length: pageCount }, () => '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] >>')
  ]
  let pdf = '%PDF-1.4\n', offsets = [0]
  objects.forEach((object, index) => { offsets.push(pdf.length); pdf += (index + 1) + ' 0 obj\n' + object + '\nendobj\n' })
  const xref = pdf.length
  pdf += 'xref\n0 ' + offsets.length + '\n0000000000 65535 f \n'
  pdf += offsets.slice(1).map(offset => String(offset).padStart(10, '0') + ' 00000 n \n').join('')
  pdf += 'trailer\n<< /Size ' + offsets.length + ' /Root 1 0 R ' + extra + ' >>\nstartxref\n' + xref + '\n%%EOF\n'
  return Buffer.from(pdf)
}

;(async () => {
  for (const useObjectStreams of [true, false]) {
    const doc = await PDFDocument.create()
    for (let i = 0; i < 137; i++) doc.addPage([595, 842])
    // An orphan page and text that resembles PDF syntax must not inflate the count.
    doc.context.register(doc.context.obj({ Type: 'Page', MediaBox: [0, 0, 595, 842] }))
    doc.setSubject('/Count 999 /Type /Page')
    const bytes = await doc.save({ useObjectStreams })
    assert.equal(await countPdfPages(bytes), 137)
    if (useObjectStreams) assert(Buffer.from(bytes).includes(Buffer.from('/ObjStm')))
  }
  const original = plainPdf(6)
  const previous = /startxref\n(\d+)/.exec(original.toString())[1]
  const updatedOffset = original.length
  const update = '2 0 obj\n<< /Type /Pages /Count 2 /Kids [3 0 R 4 0 R] >>\nendobj\n'
  const xrefOffset = updatedOffset + update.length
  const incremental = Buffer.concat([original, Buffer.from(update + 'xref\n2 1\n' + String(updatedOffset).padStart(10, '0') + ' 00000 n \ntrailer\n<< /Root 1 0 R /Size 9 /Prev ' + previous + ' >>\nstartxref\n' + xrefOffset + '\n%%EOF\n')])
  assert.equal(await countPdfPages(incremental), 2, 'latest page tree wins over superseded page dictionaries')
  const encodedNames = Buffer.from(plainPdf(3).toString().replaceAll('/Type', '/Ty#70e').replaceAll('/Page ', '/Pa#67e '))
  assert.equal(await countPdfPages(encodedNames), 3)
  await assert.rejects(countPdfPages(Buffer.from('not a PDF')))
  await assert.rejects(countPdfPages(plainPdf(2, '/Encrypt 9 0 R')), /Encrypted/)
  const cyclic = Buffer.from(plainPdf(1).toString().replace('/Kids [3 0 R]', '/Kids [2 0 R]'))
  await assert.rejects(countPdfPages(cyclic), /Invalid PDF page tree/)
  const inconsistent = Buffer.from(plainPdf(2).toString().replace('/Count 2', '/Count 8'))
  await assert.rejects(countPdfPages(inconsistent), /Uncertain/)
  console.log('PASS: classic/object-stream PDFs, escaped names, orphan objects, incremental updates, encrypted/invalid/cyclic/inconsistent fallback')

  // Verify the shipped bundle works without Node, DOM or a PDF rendering engine.
  const browserModule = { exports: {} }
  vm.runInNewContext(fs.readFileSync('utils/vendor/pdf-page-count.js', 'utf8'), {
    module: browserModule, exports: browserModule.exports, Uint8Array, setTimeout, clearTimeout, console
  })
  assert.equal(await browserModule.exports.countPdfPages(plainPdf(137)), 137)

  let reads = 0, simultaneous = 0, peak = 0
  const valid = plainPdf(137)
  const wx = { getFileSystemManager() { return { readFile(options) {
    reads++; simultaneous++; peak = Math.max(peak, simultaneous)
    setImmediate(() => {
      simultaneous--
      if (options.filePath === '/unreadable.pdf') return options.fail(new Error('unreadable'))
      const bytes = options.filePath === '/encrypted.pdf' ? plainPdf(2, '/Encrypt 9 0 R') : valid
      options.success({ data: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) })
    })
  } } } }
  const readerModule = { exports: {} }
  vm.runInNewContext(fs.readFileSync('utils/pdf-metadata.js', 'utf8'), {
    module: readerModule, wx, Uint8Array, setTimeout, require: () => browserModule.exports
  })
  const reader = readerModule.exports.readPdfMetadata
  const file = path => ({ type: 'pdf', path, size: valid.length })
  const metadata = await Promise.all([reader(file('/first.pdf')), reader(file('/first.pdf')), reader(file('/second.pdf')), reader(file('/encrypted.pdf')), reader(file('/unreadable.pdf'))])
  assert.equal(reads, 4, 'shared count requests reuse one read')
  assert.equal(peak, 1, 'large file reads are serialized to bound memory')
  assert.equal(metadata[0].pageCount, 137)
  assert.equal(metadata[0].pages.length, 137)
  assert(metadata[0].pages.every((page, index) => page.number === index + 1 && !page.thumbnailUrl))
  assert.equal(metadata[3], null)
  assert.equal(metadata[4], null)
  assert.equal(await reader({ type: 'jpg', path: '/image.jpg' }), null)
  assert.equal((await reader(file('/unreadable.pdf'))), null)
  assert.equal(reads, 5, 'failed reads are retryable')
  console.log('PASS: browser-only runtime, real page placeholders, caching, serialized memory use and nonblocking server fallback')

  const samplePath = process.env.PDF_TOOLBOX_TEST_PDF || ''
  if (fs.existsSync(samplePath)) {
    const bytes = fs.readFileSync(samplePath), start = performance.now()
    assert.equal(await countPdfPages(bytes), 137)
    console.log('PASS: user sample, ' + bytes.length + ' bytes, 137 pages, desktop parse ' + Math.round(performance.now() - start) + 'ms (no upload)')
  }
})().catch(error => { console.error(error); process.exitCode = 1 })

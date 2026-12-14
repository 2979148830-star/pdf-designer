// Only the parser and page tree are bundled; this does not render PDF content.
import PDFParser from '../tmp/pdf-metadata-build/node_modules/pdf-lib/es/core/parser/PDFParser.js'
import PDFDict from '../tmp/pdf-metadata-build/node_modules/pdf-lib/es/core/objects/PDFDict.js'
import PDFName from '../tmp/pdf-metadata-build/node_modules/pdf-lib/es/core/objects/PDFName.js'
import PDFPageTree from '../tmp/pdf-metadata-build/node_modules/pdf-lib/es/core/structures/PDFPageTree.js'
import PDFPageLeaf from '../tmp/pdf-metadata-build/node_modules/pdf-lib/es/core/structures/PDFPageLeaf.js'

export async function countPdfPages(bytes) {
  // Yield regularly so parsing a document does not hold the UI until completion.
  const context = await PDFParser.forBytesWithOptions(bytes, 100, true).parseDocument()
  if (context.trailerInfo.Encrypt) throw new Error('Encrypted PDF requires server inspection')
  const catalog = context.lookup(context.trailerInfo.Root, PDFDict)
  const root = catalog.lookup(PDFName.of('Pages'), PDFPageTree)
  const stack = [root]
  const visited = new Set()
  let pageCount = 0
  while (stack.length) {
    const node = stack.pop()
    if (visited.has(node) || visited.size >= 20000) throw new Error('Invalid PDF page tree')
    visited.add(node)
    if (node instanceof PDFPageLeaf) pageCount += 1
    else if (node instanceof PDFPageTree) {
      const kids = node.Kids()
      for (let index = kids.size() - 1; index >= 0; index -= 1) stack.push(context.lookup(kids.get(index)))
    } else throw new Error('Invalid PDF page')
  }
  if (!pageCount || root.Count().asNumber() !== pageCount) throw new Error('Uncertain PDF page count')
  return pageCount
}

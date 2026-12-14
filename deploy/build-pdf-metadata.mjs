// Install the pinned build dependencies into the ignored tmp directory first:
// npm install --prefix tmp/pdf-metadata-build --no-save --ignore-scripts pdf-lib@1.17.1 esbuild@0.25.12
import { build } from '../tmp/pdf-metadata-build/node_modules/esbuild/lib/main.js'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { resolve, dirname } from 'node:path'
await mkdir('utils/vendor', { recursive: true })
const result = await build({
  entryPoints: ['deploy/pdf-metadata-entry.js'], outfile: 'utils/vendor/pdf-page-count.js',
  bundle: true, minify: true, platform: 'browser', format: 'cjs', target: 'es2017',
  banner: { js: '// PDF page-count parser, bundled from pdf-lib 1.17.1. See pdf-page-count.LICENSE.txt.' },
  legalComments: 'inline', metafile: true,
  plugins: [{ name: 'omit-unused-font-assets', setup(bundle) {
    // pdf-lib's utility barrel imports FontNames. No fonts are used by the parser;
    // tell the bundler that this dependency has no required module side effects.
    bundle.onResolve({ filter: /^@pdf-lib\/standard-fonts$/ }, () => ({
      path: resolve('tmp/pdf-metadata-build/node_modules/@pdf-lib/standard-fonts/es/index.js'), sideEffects: false
    }))
    bundle.onLoad({ filter: /pdf-lib[\\/]es[\\/]utils[\\/]objects\.js$/ }, async args => ({
      // This constant is unused for parsing; values() only reads the font enum.
      contents: (await readFile(args.path, 'utf8')).replace('StandardFontValues = values(FontNames)', 'StandardFontValues = /* @__PURE__ */ values(FontNames)'),
      loader: 'js', resolveDir: dirname(args.path)
    }))
  } }]
})
const licenses = []
for (const [name, file] of [
  ['pdf-lib 1.17.1', 'pdf-lib/LICENSE.md'],
  ['tslib', 'tslib/CopyrightNotice.txt'],
  ['pako', 'pako/LICENSE']
]) licenses.push(name + '\n\n' + await readFile('tmp/pdf-metadata-build/node_modules/' + file, 'utf8'))
await writeFile('utils/vendor/pdf-page-count.LICENSE.txt', licenses.join('\n\n---\n\n'))
await writeFile('tmp/pdf-metadata-build/metafile.json', JSON.stringify(result.metafile))

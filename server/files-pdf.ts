import { fileURLToPath } from 'node:url'

// The PDF.js parser runs as a short-lived, restricted Node process. Only stdin
// contains the document. No canvas, external fonts, XFA or script execution.
// Keep PDF.js diagnostics (including optional canvas warnings) off stdout.
console.log = () => {}
const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs')
const chunks: Buffer[] = []
for await (const chunk of process.stdin) chunks.push(chunk)

const document = await getDocument({
  data: new Uint8Array(Buffer.concat(chunks)),
  verbosity: 0,
  maxImageSize: 0,
  useWorkerFetch: false,
  useWasm: false,
  useSystemFonts: false,
  cMapUrl: fileURLToPath(new URL('../node_modules/pdfjs-dist/cmaps/', import.meta.url)),
  standardFontDataUrl: fileURLToPath(new URL('../node_modules/pdfjs-dist/standard_fonts/', import.meta.url)),
  disableFontFace: true,
  enableXfa: false,
}).promise

if (document.numPages > 500) process.exit(2)
let text = ''
for (let index = 1; index <= document.numPages; index++) {
  const page = await document.getPage(index)
  const reader = page.streamTextContent().getReader()
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    for (const item of value.items) {
      if (!('str' in item)) continue
      text += item.str
      if (item.hasEOL) text += '\n'
      if (text.length > 240_000) process.exit(2)
    }
  }
  text += '\n\n'
  page.cleanup()
}
process.stdout.write(text.trim())

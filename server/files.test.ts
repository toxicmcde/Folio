import { test, after, before } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { crc32, deflateRawSync } from 'node:zlib'
import { resolve } from 'node:path'
import sharp from 'sharp'
import { readContent, readFile, removeFile, saveFile, sweepFiles } from './files.ts'

const cwd = process.cwd()
let sandbox: string
before(() => {
  mkdirSync('.runtime/tests', { recursive: true })
  sandbox = mkdtempSync(resolve('.runtime/tests/files-'))
  process.chdir(sandbox)
})
after(() => {
  process.chdir(cwd)
  if (sandbox) rmSync(sandbox, { recursive: true, force: true })
})

test('Keeps HTML inert and unchanged, strips path components, validates IDs, sweeps only orphaned files', async () => {
  const html = Buffer.from('<p>Äußere dich!</p><script>window.alert("hi")</script>')
  const data = await saveFile('../docs\\Übung.html', html)
  assert.equal(data.name, 'Übung.html')
  assert.equal(data.kind, 'text')
  assert.equal(data.mime, 'text/plain')
  assert.equal(readContent(data.id), html.toString())
  assert.deepEqual(readFile(data.id), html)
  assert.throws(() => readFile('../bad'), /errorFileId/)
  const orphan = await saveFile('orphan.csv', Buffer.from('A,B'))
  writeFileSync('data/uploads/other.content', '')
  sweepFiles(new Set([data.id]))
  assert.throws(() => readFile(orphan.id))
  assert.throws(() => readContent(orphan.id))
  assert.ok(existsSync('data/uploads/other.content'))
  assert.equal(readContent(data.id), html.toString())
  removeFile(data.id)
  assert.throws(() => readFile(data.id))
})

test('Handles invalid, binary, empty and oversized files', async () => {
  await assert.rejects(saveFile('evil.exe', Buffer.from('abc')), /errorFormat/)
  await assert.rejects(saveFile('bad.txt', Buffer.from('a\0b')), /errorBinary/)
  await assert.rejects(saveFile('bad.txt', Buffer.alloc(0)), /errorEmptyOrLarge/)
  await assert.rejects(saveFile('bad.txt', Buffer.alloc(240_001, 'a')), /errorTextLength/)
  await assert.rejects(saveFile('bad.txt', Buffer.alloc(13 * 1024 * 1024)), /errorEmptyOrLarge/)
  await assert.rejects(saveFile('bad.pdf', Buffer.from('abc')), /errorPdf/)
  await assert.rejects(saveFile('bad.zip', Buffer.from('abc')), /errorArchive/)
})

test('Keeps the source of large offline HTML around embedded media', async () => {
  const html = Buffer.from(
    '<img src="data:image/jpeg;base64,' + 'A'.repeat(500_000) + '"><p hidden>Lösung</p>',
  )
  const file = await saveFile('offline.htm', html)
  assert.equal(readContent(file.id), '<img src="[Eingebettete Mediendaten ausgelassen]"><p hidden>Lösung</p>')
  const en = await saveFile('offline.htm', html, 'en')
  assert.match(readContent(en.id), /Embedded media omitted/)
  assert.deepEqual(readFile(file.id), html)
})

test('Converts validated bitmap images for preview and retains original bytes', async () => {
  await assert.rejects(saveFile('bad.png', Buffer.from('<svg></svg>')), /errorImageFormat/)
  for (const format of ['jpeg', 'webp', 'png'] as const) {
    const bytes = await sharp({ create: { width: 3, height: 2, channels: 3, background: '#0080ff' } })
      [format]()
      .toBuffer()
    const file = await saveFile('aufgabe.' + format, bytes)
    assert.equal(file.kind, 'image')
    assert.deepEqual(readFile(file.id), bytes)
    assert.match(readContent(file.id), /^data:image\/webp;base64,/)
  }
})

// Self-contained one-entry ZIP. Allow a false size to test deflate limits.
function zip(path: string, raw: string, size = Buffer.byteLength(raw)): Buffer {
  const name = Buffer.from(path)
  const data = deflateRawSync(raw)
  const entry = Buffer.alloc(30)
  entry.writeUInt32LE(0x04034b50)
  entry.writeUInt16LE(20, 4)
  entry.writeUInt16LE(8, 8)
  entry.writeUInt32LE(crc32(raw), 14)
  entry.writeUInt32LE(data.length, 18)
  entry.writeUInt32LE(size, 22)
  entry.writeUInt16LE(name.length, 26)
  const central = Buffer.alloc(46)
  central.writeUInt32LE(0x02014b50)
  entry.copy(central, 6, 4)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50)
  end.writeUInt16LE(1, 8)
  end.writeUInt16LE(1, 10)
  end.writeUInt32LE(central.length + name.length, 12)
  end.writeUInt32LE(entry.length + name.length + data.length, 16)
  return Buffer.concat([entry, name, data, central, name, end])
}

test('ZIP text is read in memory and rejects path traversal, false sizes and bombs', async () => {
  const file = await saveFile('ok.zip', zip('project/app.js', 'alert("hello")'))
  assert.match(readContent(file.id), /app\.js ---\nalert/)
  assert.ok(!existsSync('project/app.js'))
  await assert.rejects(saveFile('bad.zip', zip('../evil.txt', 'x')), /errorArchive/)
  await assert.rejects(saveFile('bad.zip', zip('big.txt', 'x'.repeat(100_000), 3)), /errorArchive/)
  await assert.rejects(saveFile('bad.zip', zip('big.txt', 'x', 9 * 1024 * 1024)), /errorArchiveSize/)
  await assert.rejects(saveFile('bad.zip', zip('nested.zip', '...')), /errorArchiveEmpty/)
})

test('DOCX extracts only Word text and rejects DTDs', async () => {
  const xml =
    '<w:document xmlns:w="urn:test"><w:p><w:r><w:t>Äpfel &amp; Birnen</w:t></w:r></w:p></w:document>'
  const doc = await saveFile('übung.docx', zip('word/document.xml', xml))
  assert.equal(readContent(doc.id).trim(), 'Äpfel & Birnen')
  await assert.rejects(saveFile('dtd.docx', zip('word/document.xml', '<!DOCTYPE test>' + xml)), /errorDoctype/)
})

test('PDF.js extracts the text from a one-page PDF without system packages', async () => {
  const stream = 'BT /F1 14 Tf 50 700 Td (Hallo PDF) Tj ET'
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
  ]
  let pdf = '%PDF-1.4\n'
  let xref = 'xref\n0 6\n0000000000 65535 f \n'
  for (const [i, obj] of objects.entries()) {
    xref += String(pdf.length).padStart(10, '0') + ' 00000 n \n'
    pdf += `${i + 1} 0 obj\n${obj}\nendobj\n`
  }
  pdf += xref + `trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${pdf.length}\n%%EOF\n`
  const file = await saveFile('übung.pdf', Buffer.from(pdf))
  assert.equal(readContent(file.id).trim(), 'Hallo PDF')
})

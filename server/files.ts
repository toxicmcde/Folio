import { execFile } from 'node:child_process'
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { randomUUID } from 'node:crypto'
import { extname, join } from 'node:path'
import { crc32 } from 'node:zlib'
import { SaxesParser } from 'saxes'
import sharp from 'sharp'
import type { Upload } from '../shared.ts'
import yauzl from 'yauzl'

const MiB = 1024 * 1024
const textExtensions = new Set(
  (
    'txt md mdx markdown tex rst log csv tsv json jsonl ndjson yaml yml toml ini xml ' +
    'html htm xhtml css scss js mjs cjs jsx ts mts cts tsx vue svelte py pyw java ' +
    'rs go c cc cpp cxx h hpp cs rb sql php swift kt scala lua dart r sh bash zsh ' +
    'bat ps1 asm pas ipynb diff patch'
  ).split(' '),
)

class UploadError extends Error {
  statusCode = 400
}

function decode(bytes: Buffer): string {
  const bom = bytes.length >= 2 ? bytes.readUInt16BE() : 0
  const encoding = bom === 0xfffe ? 'utf-16le' : bom === 0xfeff ? 'utf-16be' : 'utf-8'
  let text: string
  try {
    text = new TextDecoder(encoding, { fatal: true }).decode(bytes)
  } catch {
    // Older German worksheets are often exported with this encoding.
    text = new TextDecoder('windows-1252').decode(bytes)
  }
  if (/[\x00-\x08\x0e-\x1a\x1c-\x1f]/.test(text)) {
    throw new UploadError('Die Datei enthält Binärdaten. Bitte als UTF-8-Text speichern.')
  }
  return text.replace(/\r\n?/g, '\n')
}

async function extractPdf(bytes: Buffer): Promise<string> {
  if (!bytes.subarray(0, 1024).includes('%PDF-')) throw new UploadError('Ungültiges PDF.')
  const child = fileURLToPath(new URL('./files-pdf.ts', import.meta.url))
  const library = fileURLToPath(new URL('../node_modules/pdfjs-dist', import.meta.url))
  return new Promise((resolve, reject) => {
    const proc = execFile(
      process.execPath,
      [
        '--permission',
        '--allow-fs-read=' + library,
        '--max-old-space-size=192',
        '--disallow-code-generation-from-strings',
        child,
      ],
      {
        cwd: '/',
        env: { LANG: 'C.UTF-8' },
        timeout: 12_000,
        killSignal: 'SIGKILL',
        maxBuffer: 2 * MiB,
        encoding: 'utf8',
      },
      (error, text) => {
        if (error?.code === 2)
          reject(
            new UploadError(
              'PDF zu lang. Bitte in Teile von höchstens 500 Seiten und 240.000 Zeichen aufteilen.',
            ),
          )
        else if (error) reject(new UploadError('PDF zu groß, geschützt oder nicht lesbar.'))
        else if (!text.trim())
          reject(new UploadError('Kein PDF-Text gefunden. Bitte Scans als Bilder hochladen.'))
        else resolve(text)
      },
    )
    // Encrypted or broken PDFs can make the worker exit before consuming stdin.
    proc.stdin?.on('error', () => {}).end(bytes)
  })
}

// Read Word text nodes only. Never resolve external relationships, macros or DTDs.
function wordText(xml: string): string {
  const parser = new SaxesParser()
  const chunks: string[] = []
  let depth = 0
  let inText = false
  parser.on('doctype', () => {
    throw new UploadError('DOCTYPE in Word-Dokumenten ist unzulässig.')
  })
  parser.on('opentag', ({ name }) => {
    if (++depth > 128) throw new UploadError('DOCX-Struktur zu tief verschachtelt.')
    if (name === 'w:t') inText = true
    if (name === 'w:tab') chunks.push('\t')
    if (name === 'w:br' || name === 'w:cr') chunks.push('\n')
  })
  parser.on('text', (text) => {
    if (inText) chunks.push(text)
  })
  parser.on('closetag', ({ name }) => {
    depth--
    if (name === 'w:t') inText = false
    if (name === 'w:p') chunks.push('\n')
  })
  parser.write(xml).close()
  return chunks.join('')
}

async function extractArchive(bytes: Buffer, isWord: boolean): Promise<string> {
  try {
    const zip = await yauzl.fromBufferPromise(bytes, { strictFileNames: true })
    if (zip.entryCount > 256) throw new UploadError('Zu viele Einträge im Archiv (maximal 256).')
    const results: string[] = []
    let total = 0
    let compressed = 0
    let skipped = 0
    for await (const entry of zip.eachEntry()) {
      // Read only into memory. Archive paths are never used as filesystem paths.
      const path = entry.fileName
      const type = (entry.externalFileAttributes >>> 16) & 0xf000
      if (type === 0xa000 || entry.isEncrypted() || /[\x00-\x1f\u202a-\u202e\u2066-\u2069]/.test(path)) {
        throw new UploadError('Ungültiger, verschlüsselter oder verknüpfter Eintrag im Archiv.')
      }
      if (path.endsWith('/')) continue
      if (isWord ? path !== 'word/document.xml' : !textExtensions.has(extname(path).slice(1).toLowerCase())) {
        skipped++
        continue
      }
      total += entry.uncompressedSize
      compressed += entry.compressedSize
      if (total > 8 * MiB || compressed > bytes.length || path.length > 512) {
        throw new UploadError(
          'Archiv überschreitet die Entpackgrenze von 8 MiB oder enthält ungültige Einträge.',
        )
      }
      // yauzl validates actual stream lengths, including deflated entries with false sizes.
      const stream = await zip.openReadStreamPromise(entry)
      const chunks: Buffer[] = []
      for await (const chunk of stream) chunks.push(chunk)
      const content = Buffer.concat(chunks)
      if (crc32(content) !== entry.crc32) throw new UploadError('Prüfsumme im Archiv ungültig.')
      const text = decode(content)
      results.push(isWord ? wordText(text) : `--- ${path} ---\n${text}`)
    }
    const result = results.join('\n\n')
    if (!result.trim()) throw new UploadError('Kein unterstützter Text im Dokument oder Archiv gefunden.')
    return !isWord && skipped ? `[Übersprungene Dateien: ${skipped}]\n${result}` : result
  } catch (error) {
    if (error instanceof UploadError) throw error
    throw new UploadError('Das Archiv ist ungültig oder konnte nicht sicher gelesen werden.')
  }
}

const imageMimes = new Map([
  ['png', 'image/png'],
  ['jpg', 'image/jpeg'],
  ['jpeg', 'image/jpeg'],
  ['webp', 'image/webp'],
])

async function imageContent(bytes: Buffer, mime: string): Promise<string> {
  const match =
    mime === 'image/png'
      ? bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a'
      : mime === 'image/jpeg'
        ? bytes.subarray(0, 3).toString('hex') === 'ffd8ff'
        : bytes.subarray(0, 4).equals(Buffer.from('RIFF')) &&
          bytes.subarray(8, 12).equals(Buffer.from('WEBP'))
  if (!match) throw new UploadError('Dateiinhalt und Bildformat stimmen nicht überein.')
  let normalized: Buffer
  try {
    normalized = await sharp(bytes, { limitInputPixels: 24_000_000 })
      .autoOrient()
      .resize(2560, 2560, { fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 92 })
      .timeout({ seconds: 8 })
      .toBuffer()
  } catch {
    throw new UploadError('Das Bild ist beschädigt oder zu groß (maximal 24 Megapixel).')
  }
  if (normalized.length > 4 * MiB) throw new UploadError('Bitte verkleinere das Bild.')
  return 'data:image/webp;base64,' + normalized.toString('base64')
}

async function parseFile(extension: string, bytes: Buffer) {
  const imageMime = imageMimes.get(extension)
  if (imageMime)
    return { mime: imageMime, kind: 'image' as const, content: await imageContent(bytes, imageMime) }
  let mime = 'text/plain'
  let content: string
  switch (extension) {
    case 'pdf':
      mime = 'application/pdf'
      content = await extractPdf(bytes)
      break
    case 'docx':
      mime = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      content = await extractArchive(bytes, true)
      break
    case 'zip':
      mime = 'application/zip'
      content = await extractArchive(bytes, false)
      break
    default:
      if (!textExtensions.has(extension)) throw new UploadError('Dieses Dateiformat wird nicht unterstützt.')
      content = decode(bytes)
      // Offline HTML often includes megabytes of binary assets. Preserve the
      // surrounding source (including inline JS and hidden markup) as plain text.
      if (['htm', 'html', 'xhtml'].includes(extension) && content.length > 240_000) {
        content = content.replace(
          /data:(?:image|audio|video|font)\/[^;,\s]{1,100};base64,[a-z0-9+/=\r\n]+/gi,
          '[Eingebettete Mediendaten ausgelassen]',
        )
      }
  }
  if (!content.trim()) throw new UploadError('Die Datei enthält keinen Text.')
  if (content.length > 240_000)
    throw new UploadError('Zu viel Text. Bitte die Datei in Teile mit höchstens 240.000 Zeichen aufteilen.')
  return { mime, kind: 'text' as const, content }
}

const directory = 'data/uploads'
const validId = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/

function filePath(id: string, suffix: 'original' | 'content'): string {
  if (!validId.test(id)) throw new UploadError('Ungültige Datei-ID.')
  return join(directory, id + '.' + suffix)
}

export async function saveFile(filename: string, bytes: Buffer): Promise<Upload> {
  if (bytes.length === 0 || bytes.length > 12 * MiB)
    throw new UploadError('Datei leer oder größer als 12 MiB.')
  const name = filename
    .split(/[\\/]/)
    .pop()!
    .replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g, '')
    .trim()
  if (!name || Buffer.byteLength(name) > 255) throw new UploadError('Dateiname fehlt oder ist zu lang.')
  const { mime, kind, content } = await parseFile(extname(name).slice(1).toLowerCase(), bytes)
  const id = randomUUID()
  mkdirSync(directory, { recursive: true, mode: 0o700 })
  try {
    writeFileSync(filePath(id, 'original'), bytes, { flag: 'wx', mode: 0o600 })
    writeFileSync(filePath(id, 'content'), content, { flag: 'wx', mode: 0o600 })
  } catch {
    removeFile(id)
    throw new Error('Nicht genügend Speicherplatz oder fehlende Schreibrechte für Uploads.')
  }
  return { id, name, size: bytes.length, mime, kind }
}

export function readFile(id: string): Buffer {
  return readFileSync(filePath(id, 'original'))
}

export function readContent(id: string): string {
  return readFileSync(filePath(id, 'content'), 'utf8')
}

export function removeFile(id: string): void {
  rmSync(filePath(id, 'original'), { force: true })
  rmSync(filePath(id, 'content'), { force: true })
}

export function sweepFiles(keep: Set<string>): void {
  mkdirSync(directory, { recursive: true, mode: 0o700 })
  for (const filename of readdirSync(directory)) {
    const id = filename.replace(/\.(original|content)$/, '')
    if (filename !== id && validId.test(id) && !keep.has(id))
      rmSync(join(directory, filename), { force: true })
  }
}

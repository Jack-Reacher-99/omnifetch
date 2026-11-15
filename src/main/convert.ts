import { BrowserWindow, session } from 'electron'
import { basename, join } from 'path'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { pathToFileURL } from 'url'
import type { ConvertOptions, ConvertRequest, FileTargets, TargetFormat } from '@shared/types'
import { AUDIO_FORMATS, IMAGE_FORMATS, VIDEO_FORMATS, categoryOf, extOf } from '@shared/formats'
import { libreOfficePath, requireFfmpeg } from './binaries'
import { lastError, run } from './exec'
import { addJob, JobContext } from './jobs'
import { baseOf, convertMedia, uniquePath } from './media'
import { outputDir } from './settings'

// ------------------------------------------------------------ target lists

const LABEL: Record<string, string> = {
  pdf: 'PDF', docx: 'Word (DOCX)', doc: 'Word 97-2003 (DOC)', odt: 'OpenDocument Text', rtf: 'Rich Text (RTF)',
  txt: 'Plain text', html: 'HTML', md: 'Markdown', epub: 'EPUB e-book', xlsx: 'Excel (XLSX)', xls: 'Excel 97-2003 (XLS)',
  ods: 'OpenDocument Sheet', csv: 'CSV', tsv: 'TSV', json: 'JSON', yaml: 'YAML', pptx: 'PowerPoint (PPTX)',
  odp: 'OpenDocument Slides', jpg: 'JPG', png: 'PNG', webp: 'WebP', avif: 'AVIF', tiff: 'TIFF', gif: 'GIF', bmp: 'BMP', ico: 'ICO'
}

/** source ext → [targets handled in-app, targets that need LibreOffice] */
const DOC_MATRIX: Record<string, [string[], string[]]> = {
  pdf: [['docx', 'txt', 'html', 'md', 'png', 'jpg'], []],
  docx: [['pdf', 'html', 'txt'], ['odt', 'rtf', 'doc', 'epub']],
  doc: [[], ['pdf', 'docx', 'odt', 'rtf', 'txt', 'html']],
  odt: [[], ['pdf', 'docx', 'doc', 'rtf', 'txt', 'html', 'epub']],
  rtf: [[], ['pdf', 'docx', 'odt', 'txt', 'html']],
  epub: [[], ['pdf', 'docx', 'odt', 'txt', 'html']],
  txt: [['pdf', 'docx', 'html'], ['odt', 'rtf']],
  md: [['html', 'pdf', 'docx', 'txt'], []],
  html: [['pdf', 'docx', 'txt'], ['odt', 'rtf']],
  xlsx: [['csv', 'tsv', 'json', 'html', 'pdf'], ['ods', 'xls']],
  csv: [['xlsx', 'tsv', 'json', 'html', 'pdf'], ['ods', 'xls']],
  tsv: [['xlsx', 'csv', 'json', 'html', 'pdf'], ['ods', 'xls']],
  xls: [[], ['xlsx', 'csv', 'ods', 'pdf', 'html']],
  ods: [[], ['xlsx', 'csv', 'xls', 'pdf', 'html']],
  pptx: [[], ['pdf', 'odp']],
  ppt: [[], ['pdf', 'pptx', 'odp']],
  odp: [[], ['pdf', 'pptx']],
  json: [['yaml', 'csv', 'xlsx'], []],
  yaml: [['json'], []]
}

const ALIAS: Record<string, string> = { jpeg: 'jpg', jfif: 'jpg', tif: 'tiff', htm: 'html', markdown: 'md', yml: 'yaml', aif: 'aiff', mpeg: 'mpg' }
const norm = (ext: string) => ALIAS[ext] ?? ext

export function targetsFor(path: string): FileTargets {
  const ext = norm(extOf(path))
  const category = categoryOf(path)
  const mk = (list: string[], group: string, unavailable = false): TargetFormat[] =>
    list.filter((e) => e !== ext).map((e) => ({ ext: e, label: LABEL[e] ?? e.toUpperCase(), group, unavailable }))
  let targets: TargetFormat[] = []
  if (category === 'video') targets = [...mk(VIDEO_FORMATS, 'Video'), ...mk(AUDIO_FORMATS, 'Audio only')]
  else if (category === 'audio') targets = mk(AUDIO_FORMATS, 'Audio')
  else if (category === 'image') targets = [...mk(IMAGE_FORMATS, 'Image'), ...mk(['pdf'], 'Document')]
  else if (DOC_MATRIX[ext]) {
    const [builtin, office] = DOC_MATRIX[ext]
    const hasLo = !!libreOfficePath()
    targets = [...mk(builtin, 'Built-in'), ...mk(office, hasLo ? 'Via LibreOffice' : 'Needs LibreOffice', !hasLo)]
  }
  let size = 0
  try {
    size = statSync(path).size
  } catch {
    /* unreadable */
  }
  return { path, name: basename(path), size, category, targets }
}

// ---------------------------------------------------------------- helpers

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

const PAGE_CSS = `
  body{font-family:-apple-system,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;font-size:11pt;line-height:1.5;color:#111;margin:0}
  h1,h2,h3{line-height:1.25} img{max-width:100%} pre{white-space:pre-wrap;word-wrap:break-word;font-family:Consolas,Menlo,monospace;font-size:10pt}
  code{font-family:Consolas,Menlo,monospace} table{border-collapse:collapse;margin:8pt 0} th,td{border:1px solid #999;padding:3pt 6pt;font-size:9.5pt;text-align:left;vertical-align:top}
  th{background:#eee} blockquote{border-left:3px solid #bbb;margin-left:0;padding-left:12pt;color:#444}`

const wrapHtml = (body: string, title: string) =>
  `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>${PAGE_CSS}</style></head><body>${body}</body></html>`

function htmlToText(html: string): string {
  return html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|h[1-6]|li|tr|table|blockquote|pre)>/gi, '\n')
    .replace(/<\/t[dh]>/gi, '\t')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/** Render HTML to PDF in a locked-down hidden window: no scripts, no network. */
async function htmlToPdf(html: string, baseDir?: string): Promise<Buffer> {
  const tmp = mkdtempSync(join(tmpdir(), 'omnifetch-'))
  const file = join(baseDir ?? tmp, `.omnifetch-print-${Date.now()}.html`)
  const ses = session.fromPartition('print-' + Date.now())
  ses.webRequest.onBeforeRequest((d, cb) => cb({ cancel: !/^(file|data|blob|about):/.test(d.url) }))
  const win = new BrowserWindow({
    show: false,
    webPreferences: { javascript: false, sandbox: true, contextIsolation: true, nodeIntegration: false, session: ses }
  })
  try {
    writeFileSync(file, html)
    await win.loadFile(file)
    return await win.webContents.printToPDF({
      printBackground: true,
      pageSize: 'A4',
      margins: { top: 0.7, bottom: 0.7, left: 0.7, right: 0.7 }
    })
  } finally {
    win.destroy()
    rmSync(file, { force: true })
    rmSync(tmp, { recursive: true, force: true })
  }
}

async function htmlToDocx(html: string): Promise<Buffer> {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const HTMLtoDOCX = require('html-to-docx') as (h: string, hdr: null, o: object) => Promise<Buffer | ArrayBuffer>
  const out = await HTMLtoDOCX(html, null, { table: { row: { cantSplit: true } }, footer: false })
  return Buffer.isBuffer(out) ? out : Buffer.from(out as ArrayBuffer)
}

async function libreOffice(input: string, target: string, ctx: JobContext): Promise<Buffer> {
  const lo = libreOfficePath()
  if (!lo) throw new Error('This conversion needs LibreOffice (free). Install it from libreoffice.org, then try again.')
  const tmp = mkdtempSync(join(tmpdir(), 'omnifetch-lo-'))
  try {
    const filter = target === 'txt' ? 'txt:Text' : target
    const args = [
      `-env:UserInstallation=${pathToFileURL(join(tmp, 'profile')).href}`,
      '--headless', '--norestore', '--nolockcheck', '--convert-to', filter, '--outdir', join(tmp, 'out'), input
    ]
    const r = await run(lo, args, { signal: ctx.signal })
    const produced = (() => {
      try {
        return readdirSync(join(tmp, 'out'))
      } catch {
        return []
      }
    })()
    if (!produced.length) throw new Error(lastError(r.stderr, 'LibreOffice could not convert this file'))
    return readFileSync(join(tmp, 'out', produced[0]))
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
}

// -------------------------------------------------------------------- PDF

interface PdfLine { text: string; size: number; y: number; gap: number }

async function loadPdf(path: string) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const data = new Uint8Array(readFileSync(path))
  return pdfjs.getDocument({ data, useSystemFonts: true, verbosity: 0 }).promise
}

/** Extract text as paragraphs with a rough heading level, page by page. */
async function pdfBlocks(path: string, ctx: JobContext): Promise<{ text: string; heading: number; pageBreak?: boolean }[]> {
  const doc = await loadPdf(path)
  const blocks: { text: string; heading: number; pageBreak?: boolean }[] = []
  const sizes: number[] = []
  const pages: PdfLine[][] = []
  for (let p = 1; p <= doc.numPages; p++) {
    if (ctx.signal.aborted) throw new Error('Canceled')
    const page = await doc.getPage(p)
    const content = await page.getTextContent()
    const lines: PdfLine[] = []
    let cur: PdfLine | null = null
    for (const it of content.items as any[]) {
      if (typeof it.str !== 'string') continue
      const y = it.transform[5]
      const size = Math.abs(it.transform[3]) || it.height || 10
      if (!cur || Math.abs(cur.y - y) > size * 0.5) {
        const gap: number = cur ? cur.y - y : 0
        cur = { text: it.str, size, y, gap }
        lines.push(cur)
      } else {
        cur.text += it.str
        cur.size = Math.max(cur.size, size)
      }
    }
    for (const l of lines) if (l.text.trim()) sizes.push(Math.round(l.size * 2) / 2)
    pages.push(lines.filter((l) => l.text.trim()))
    ctx.update({ progress: Math.round((p / doc.numPages) * 80) })
  }
  const body = [...sizes].sort((a, b) => a - b)[Math.floor(sizes.length / 2)] || 10
  pages.forEach((lines, pi) => {
    let para: PdfLine[] = []
    let firstOnPage = true
    const flush = () => {
      if (!para.length) return
      const size = Math.max(...para.map((l) => l.size))
      const text = para.map((l) => l.text.trim()).join(' ').replace(/(\w)- (\w)/g, '$1$2').replace(/\s+/g, ' ')
      const heading = text.length < 140 && size >= body * 1.6 ? 1 : text.length < 140 && size >= body * 1.25 ? 2 : 0
      blocks.push({ text, heading, pageBreak: firstOnPage && pi > 0 })
      firstOnPage = false
      para = []
    }
    for (const l of lines) {
      const prev = para[para.length - 1]
      if (prev && (l.gap > prev.size * 1.7 || l.gap < 0 || Math.abs(l.size - prev.size) > 1.5)) flush()
      para.push(l)
    }
    flush()
  })
  if (!blocks.length) throw new Error('No selectable text found in this PDF (it may be a scan). Convert it to images instead.')
  return blocks
}

async function pdfToDocx(path: string, ctx: JobContext): Promise<Buffer> {
  const blocks = await pdfBlocks(path, ctx)
  const { Document, Packer, Paragraph, HeadingLevel } = await import('docx')
  const doc = new Document({
    sections: [{
      children: blocks.map(
        (b) =>
          new Paragraph({
            text: b.text,
            heading: b.heading === 1 ? HeadingLevel.HEADING_1 : b.heading === 2 ? HeadingLevel.HEADING_2 : undefined,
            pageBreakBefore: !!b.pageBreak,
            spacing: { after: 160 }
          })
      )
    }]
  })
  return Packer.toBuffer(doc)
}

async function pdfToImages(path: string, target: 'png' | 'jpg', dir: string, ctx: JobContext): Promise<string[]> {
  const { createCanvas } = await import('@napi-rs/canvas')
  const doc = await loadPdf(path)
  const base = baseOf(path)
  const many = doc.numPages > 1
  const outDir = many ? uniqueDir(dir, `${base} - pages`) : dir
  const outputs: string[] = []
  for (let p = 1; p <= doc.numPages; p++) {
    if (ctx.signal.aborted) throw new Error('Canceled')
    const page = await doc.getPage(p)
    const viewport = page.getViewport({ scale: 2 })
    const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height))
    const c2d = canvas.getContext('2d')
    c2d.fillStyle = '#fff'
    c2d.fillRect(0, 0, canvas.width, canvas.height)
    await page.render({ canvasContext: c2d as any, canvas: canvas as any, viewport }).promise
    const buf = target === 'png' ? canvas.toBuffer('image/png') : canvas.toBuffer('image/jpeg', 90)
    const out = many ? join(outDir, `page-${String(p).padStart(3, '0')}.${target}`) : uniquePath(dir, base, target)
    writeFileSync(out, buf)
    outputs.push(out)
    ctx.update({ progress: Math.round((p / doc.numPages) * 100), stage: `Page ${p} of ${doc.numPages}` })
  }
  return outputs
}

function uniqueDir(parent: string, name: string): string {
  let p = join(parent, name)
  for (let i = 1; ; i++) {
    try {
      statSync(p)
      p = join(parent, `${name} (${i})`)
    } catch {
      mkdirSync(p, { recursive: true })
      return p
    }
  }
}

// ----------------------------------------------------------------- images

async function decodeImage(path: string): Promise<Buffer | string> {
  const ext = extOf(path)
  if (ext === 'heic' || ext === 'heif') {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const heic = require('heic-convert') as (o: object) => Promise<ArrayBuffer>
    return Buffer.from(await heic({ buffer: readFileSync(path), format: 'PNG' }))
  }
  if (ext === 'bmp' || ext === 'ico') {
    const tmp = join(mkdtempSync(join(tmpdir(), 'omnifetch-')), 'in.png')
    try {
      const r = await run(requireFfmpeg(), ['-y', '-i', path, '-frames:v', '1', tmp])
      if (r.code !== 0) throw new Error(lastError(r.stderr, 'Could not read this image'))
      return readFileSync(tmp)
    } finally {
      rmSync(join(tmp, '..'), { recursive: true, force: true })
    }
  }
  return path
}

async function imageToBuffer(path: string, target: string, o: ConvertOptions): Promise<Buffer> {
  const sharp = (await import('sharp')).default
  const animated = (target === 'gif' || target === 'webp') && ['gif', 'webp'].includes(extOf(path))
  let img = sharp(await decodeImage(path), { animated, density: extOf(path) === 'svg' ? 192 : undefined }).rotate()
  if (o.imageWidth || o.imageHeight) {
    img = img.resize({ width: o.imageWidth || undefined, height: o.imageHeight || undefined, fit: 'inside', withoutEnlargement: false })
  }
  const q = Math.min(100, Math.max(1, o.imageQuality ?? 88))
  switch (target) {
    case 'jpg':
      return img.flatten({ background: '#ffffff' }).jpeg({ quality: q, mozjpeg: true }).toBuffer()
    case 'png':
      return img.png({ compressionLevel: 9 }).toBuffer()
    case 'webp':
      return img.webp({ quality: q }).toBuffer()
    case 'avif':
      return img.avif({ quality: Math.min(q, 90) }).toBuffer()
    case 'tiff':
      return img.tiff({ quality: q, compression: 'lzw' }).toBuffer()
    case 'gif':
      return img.gif().toBuffer()
    case 'ico': {
      const png = await img.resize({ width: 256, height: 256, fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer()
      const head = Buffer.alloc(22)
      head.writeUInt16LE(1, 2) // type: icon
      head.writeUInt16LE(1, 4) // one image
      head.writeUInt16LE(1, 10) // planes  (width/height bytes stay 0 = 256)
      head.writeUInt16LE(32, 12) // bpp
      head.writeUInt32LE(png.length, 14)
      head.writeUInt32LE(22, 18)
      return Buffer.concat([head, png])
    }
    case 'bmp': {
      const { data, info } = await img.flatten({ background: '#ffffff' }).removeAlpha().raw().toBuffer({ resolveWithObject: true })
      const row = Math.ceil((info.width * 3) / 4) * 4
      const out = Buffer.alloc(54 + row * info.height)
      out.write('BM')
      out.writeUInt32LE(out.length, 2)
      out.writeUInt32LE(54, 10)
      out.writeUInt32LE(40, 14)
      out.writeInt32LE(info.width, 18)
      out.writeInt32LE(info.height, 22)
      out.writeUInt16LE(1, 26)
      out.writeUInt16LE(24, 28)
      out.writeUInt32LE(row * info.height, 34)
      for (let y = 0; y < info.height; y++) {
        const dst = 54 + (info.height - 1 - y) * row
        for (let x = 0; x < info.width; x++) {
          const s = (y * info.width + x) * 3
          out[dst + x * 3] = data[s + 2]
          out[dst + x * 3 + 1] = data[s + 1]
          out[dst + x * 3 + 2] = data[s]
        }
      }
      return out
    }
    default:
      throw new Error(`Unsupported image format: ${target}`)
  }
}

/** Build one PDF from images and/or PDFs, in the given order. */
async function buildPdf(files: string[], ctx: JobContext): Promise<Buffer> {
  const { PDFDocument } = await import('pdf-lib')
  const out = await PDFDocument.create()
  for (let i = 0; i < files.length; i++) {
    if (ctx.signal.aborted) throw new Error('Canceled')
    const f = files[i]
    if (extOf(f) === 'pdf') {
      const src = await PDFDocument.load(readFileSync(f), { ignoreEncryption: true })
      for (const p of await out.copyPages(src, src.getPageIndices())) out.addPage(p)
    } else {
      const isJpg = ['jpg', 'jpeg', 'jfif'].includes(extOf(f))
      const img = isJpg ? await out.embedJpg(readFileSync(f)) : await out.embedPng(await imageToBuffer(f, 'png', {}))
      const page = out.addPage([img.width, img.height])
      page.drawImage(img, { x: 0, y: 0, width: img.width, height: img.height })
    }
    ctx.update({ progress: Math.round(((i + 1) / files.length) * 95) })
  }
  return Buffer.from(await out.save())
}

// ----------------------------------------------------------- spreadsheets

interface Sheet { name: string; rows: string[][] }

async function readSheets(path: string): Promise<Sheet[]> {
  const ExcelJS = (await import('exceljs')).default
  const wb = new ExcelJS.Workbook()
  const ext = extOf(path)
  if (ext === 'xlsx') await wb.xlsx.readFile(path)
  else await wb.csv.readFile(path, { parserOptions: { delimiter: ext === 'tsv' ? '\t' : ',' }, map: (v: unknown) => v } as any)
  const sheets: Sheet[] = []
  wb.eachSheet((ws) => {
    const rows: string[][] = []
    ws.eachRow({ includeEmpty: true }, (row) => {
      const cells: string[] = []
      for (let c = 1; c <= ws.columnCount; c++) cells.push(row.getCell(c).text ?? '')
      rows.push(cells)
    })
    sheets.push({ name: ws.name, rows })
  })
  if (!sheets.length) throw new Error('This spreadsheet is empty')
  return sheets
}

const delimited = (rows: string[][], sep: string) =>
  rows.map((r) => r.map((c) => (/["\n\r]/.test(c) || c.includes(sep) ? `"${c.replace(/"/g, '""')}"` : c)).join(sep)).join('\r\n')

function sheetObjects(s: Sheet): Record<string, string>[] {
  const [head = [], ...rest] = s.rows
  const keys = head.map((h, i) => h.trim() || `column${i + 1}`)
  return rest.filter((r) => r.some((c) => c !== '')).map((r) => Object.fromEntries(keys.map((k, i) => [k, r[i] ?? ''])))
}

const sheetsHtml = (sheets: Sheet[]) =>
  sheets
    .map(
      (s) =>
        `${sheets.length > 1 ? `<h2>${esc(s.name)}</h2>` : ''}<table>${s.rows
          .map((r, i) => `<tr>${r.map((c) => (i === 0 ? `<th>${esc(c)}</th>` : `<td>${esc(c)}</td>`)).join('')}</tr>`)
          .join('')}</table>`
    )
    .join('')

async function rowsToXlsx(sheets: Sheet[]): Promise<Buffer> {
  const ExcelJS = (await import('exceljs')).default
  const wb = new ExcelJS.Workbook()
  for (const s of sheets) {
    const ws = wb.addWorksheet(s.name.slice(0, 31) || 'Sheet1')
    for (const r of s.rows) ws.addRow(r.map((c) => (c !== '' && /^-?\d+(\.\d+)?$/.test(c) && c.length < 16 ? Number(c) : c)))
  }
  return Buffer.from(await wb.xlsx.writeBuffer())
}

function jsonToSheet(value: unknown): Sheet {
  const list = Array.isArray(value) ? value : [value]
  const keys: string[] = []
  for (const row of list) {
    if (row && typeof row === 'object' && !Array.isArray(row)) for (const k of Object.keys(row)) if (!keys.includes(k)) keys.push(k)
  }
  if (!keys.length) keys.push('value')
  const cell = (v: unknown) => (v == null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v))
  const rows = list.map((row) =>
    row && typeof row === 'object' && !Array.isArray(row) ? keys.map((k) => cell((row as any)[k])) : [cell(row)]
  )
  return { name: 'Sheet1', rows: [keys, ...rows] }
}

// ------------------------------------------------------------- dispatcher

/** Convert a document / sheet / data file. Returns the output bytes (or file list for multi-file results). */
async function convertDocument(input: string, target: string, dir: string, ctx: JobContext): Promise<string[]> {
  const ext = norm(extOf(input))
  const base = baseOf(input)
  const save = (data: Buffer | string, suffix = ''): string[] => {
    const out = uniquePath(dir, base + suffix, target)
    writeFileSync(out, data)
    return [out]
  }
  const [builtin = [], office = []] = DOC_MATRIX[ext] ?? []
  if (!builtin.includes(target)) {
    if (!office.includes(target)) throw new Error(`Converting .${ext} to .${target} is not supported`)
    ctx.update({ stage: 'Converting with LibreOffice', progress: -1 })
    return save(await libreOffice(input, target, ctx))
  }
  ctx.update({ stage: 'Converting', progress: -1 })

  if (ext === 'pdf') {
    if (target === 'png' || target === 'jpg') return pdfToImages(input, target, dir, ctx)
    if (target === 'docx') return save(await pdfToDocx(input, ctx))
    const blocks = await pdfBlocks(input, ctx)
    if (target === 'txt') return save(blocks.map((b) => b.text).join('\n\n'))
    if (target === 'md') return save(blocks.map((b) => (b.heading ? '#'.repeat(b.heading) + ' ' : '') + b.text).join('\n\n'))
    return save(wrapHtml(blocks.map((b) => (b.heading ? `<h${b.heading}>${esc(b.text)}</h${b.heading}>` : `<p>${esc(b.text)}</p>`)).join('\n'), base))
  }

  if (['docx', 'txt', 'md', 'html'].includes(ext)) {
    let html: string
    if (ext === 'docx') {
      const mammoth = await import('mammoth')
      if (target === 'txt') return save((await mammoth.extractRawText({ path: input })).value)
      html = wrapHtml((await mammoth.convertToHtml({ path: input })).value, base)
    } else {
      const text = readFileSync(input, 'utf8').replace(/^﻿/, '')
      if (ext === 'txt') html = wrapHtml(`<pre>${esc(text)}</pre>`, base)
      else if (ext === 'md') {
        const { marked } = await import('marked')
        if (target === 'txt') return save(htmlToText(await marked.parse(text)))
        html = wrapHtml(await marked.parse(text), base)
      } else html = text
    }
    if (target === 'html') return save(html)
    if (target === 'txt') return save(htmlToText(html))
    if (target === 'pdf') return save(await htmlToPdf(html, ext === 'html' ? join(input, '..') : undefined))
    if (target === 'docx') {
      // Paragraphs keep line breaks better than <pre> in Word.
      const src = ext === 'txt' ? wrapHtml(readFileSync(input, 'utf8').split(/\r?\n/).map((l) => `<p>${esc(l) || '&nbsp;'}</p>`).join(''), base) : html
      return save(await htmlToDocx(src))
    }
  }

  if (['xlsx', 'csv', 'tsv'].includes(ext)) {
    const sheets = await readSheets(input)
    if (target === 'xlsx') return save(await rowsToXlsx(sheets))
    if (target === 'html') return save(wrapHtml(sheetsHtml(sheets), base))
    if (target === 'pdf') return save(await htmlToPdf(wrapHtml(sheetsHtml(sheets), base)))
    if (target === 'json') {
      const data = sheets.length === 1 ? sheetObjects(sheets[0]) : Object.fromEntries(sheets.map((s) => [s.name, sheetObjects(s)]))
      return save(JSON.stringify(data, null, 2))
    }
    const sep = target === 'tsv' ? '\t' : ','
    return sheets.flatMap((s) => save(delimited(s.rows, sep), sheets.length > 1 ? ` - ${s.name}` : ''))
  }

  if (ext === 'json' || ext === 'yaml') {
    const yaml = await import('js-yaml')
    const text = readFileSync(input, 'utf8').replace(/^﻿/, '')
    const value = ext === 'json' ? JSON.parse(text) : yaml.load(text)
    if (target === 'json') return save(JSON.stringify(value, null, 2))
    if (target === 'yaml') return save(yaml.dump(value))
    const sheet = jsonToSheet(value)
    return save(target === 'csv' ? delimited(sheet.rows, ',') : await rowsToXlsx([sheet]))
  }
  throw new Error(`Converting .${ext} to .${target} is not supported`)
}

async function convertOne(input: string, target: string, o: ConvertOptions, dir: string, ctx: JobContext): Promise<string[]> {
  const cat = categoryOf(input)
  if (cat === 'video' || cat === 'audio') return [await convertMedia(input, target, o, ctx, dir)]
  if (cat === 'image') {
    ctx.update({ stage: 'Converting', progress: -1 })
    const data = target === 'pdf' ? await buildPdf([input], ctx) : await imageToBuffer(input, target, o)
    const out = uniquePath(dir, baseOf(input), target)
    writeFileSync(out, data)
    return [out]
  }
  return convertDocument(input, target, dir, ctx)
}

export function startConvert(req: ConvertRequest): string[] {
  const target = norm(req.target.toLowerCase())
  if (!req.files.length) throw new Error('Add at least one file')
  const label = `→ ${target.toUpperCase()}`

  if (req.options.mergePdf && target === 'pdf' && req.files.length > 1) {
    return [
      addJob({ kind: 'convert', title: `${req.files.length} files merged into one PDF`, subtitle: label }, async (ctx) => {
        ctx.update({ stage: 'Merging' })
        const out = uniquePath(outputDir(req.outputDir), baseOf(req.files[0]) + ' - merged', 'pdf')
        writeFileSync(out, await buildPdf(req.files, ctx))
        return [out]
      })
    ]
  }
  return req.files.map((f) =>
    addJob({ kind: 'convert', title: basename(f), subtitle: label }, (ctx) =>
      convertOne(f, target, req.options, outputDir(req.outputDir), ctx)
    )
  )
}

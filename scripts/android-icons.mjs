// Regenerates the Android launcher and splash images from build/icon.svg.
import sharp from 'sharp'
import { readdirSync } from 'fs'
import { join } from 'path'

const res = 'android/app/src/main/res'
const arrow = `<g fill="none" stroke="#fff" stroke-width="76" stroke-linecap="round" stroke-linejoin="round"><path d="M512 270v340"/><path d="M352 470l160 160 160-160"/><path d="M320 754h384"/></g>`
const grad = `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7c76ff"/><stop offset="1" stop-color="#2dc8de"/></linearGradient></defs>`
const svg = (body) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024">${grad}${body}</svg>`)
const square = svg(`<rect x="64" y="64" width="896" height="896" rx="208" fill="url(#g)"/>${arrow}`)
const round = svg(`<circle cx="512" cy="512" r="470" fill="url(#g)"/><g transform="translate(512 512) scale(.82) translate(-512 -512)">${arrow}</g>`)
// Adaptive icons crop to the middle two thirds, so the arrow is drawn smaller on a full-bleed gradient.
const foreground = svg(`<rect width="1024" height="1024" fill="url(#g)"/><g transform="translate(512 512) scale(.5) translate(-512 -512)">${arrow}</g>`)
const splash = (w, h) =>
  Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="100%" height="100%" fill="#0b0d12"/></svg>`)

const sizes = { mdpi: 48, hdpi: 72, xhdpi: 96, xxhdpi: 144, xxxhdpi: 192 }
for (const [d, s] of Object.entries(sizes)) {
  const dir = join(res, `mipmap-${d}`)
  await sharp(square, { density: 300 }).resize(s, s).png().toFile(join(dir, 'ic_launcher.png'))
  await sharp(round, { density: 300 }).resize(s, s).png().toFile(join(dir, 'ic_launcher_round.png'))
  const f = Math.round(s * 2.25)
  await sharp(foreground, { density: 300 }).resize(f, f).png().toFile(join(dir, 'ic_launcher_foreground.png'))
}
for (const d of readdirSync(res).filter((n) => n.startsWith('drawable'))) {
  const file = join(res, d, 'splash.png')
  try {
    const { width, height } = await sharp(file).metadata()
    const logo = await sharp(square, { density: 300 }).resize(Math.round(Math.min(width, height) * 0.28)).png().toBuffer()
    await sharp(splash(width, height)).composite([{ input: logo, gravity: 'centre' }]).png().toFile(file + '.tmp')
    const { renameSync } = await import('fs')
    renameSync(file + '.tmp', file)
  } catch {
    /* no splash image in this folder */
  }
}
console.log('Android icons updated')

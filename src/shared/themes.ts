// Colourways for the interface. Values are "r g b" triplets used through CSS variables.
export interface Theme {
  id: string
  name: string
  blurb: string
  dark: boolean
  colors: {
    bg: string; panel: string; raised: string; edge: string; line: string; ink: string; mute: string
    accent: string; onaccent: string; accent2: string; accent3: string; lcd: string; lcdink: string; ok: string; bad: string
  }
}

export const THEMES: Theme[] = [
  {
    id: 'graphite', name: 'Graphite', blurb: 'Charcoal deck, amber keys', dark: true,
    colors: { bg: '22 22 25', panel: '38 38 43', raised: '54 54 61', edge: '0 0 0', line: '70 70 78', ink: '242 239 230', mute: '164 160 150',
      accent: '255 112 32', onaccent: '20 10 0', accent2: '255 200 40', accent3: '90 200 250', lcd: '168 196 128', lcdink: '24 36 18', ok: '92 220 130', bad: '255 96 96' }
  },
  {
    id: 'cream', name: 'Cream ’84', blurb: 'Warm hi-fi beige, red record key', dark: false,
    colors: { bg: '233 222 199', panel: '250 244 229', raised: '224 211 185', edge: '44 33 24', line: '196 180 150', ink: '44 33 24', mute: '122 104 84',
      accent: '216 58 38', onaccent: '255 248 236', accent2: '236 156 28', accent3: '38 110 140', lcd: '186 200 148', lcdink: '32 44 22', ok: '34 128 70', bad: '186 36 36' }
  },
  {
    id: 'arcade', name: 'Arcade', blurb: 'Midnight cabinet, neon magenta', dark: true,
    colors: { bg: '13 11 38', panel: '25 21 66', raised: '40 34 96', edge: '4 3 18', line: '62 54 130', ink: '238 235 255', mute: '156 150 208',
      accent: '255 56 168', onaccent: '255 255 255', accent2: '0 228 255', accent3: '255 222 60', lcd: '6 26 44', lcdink: '90 240 255', ok: '80 250 160', bad: '255 92 112' }
  },
  {
    id: 'mint', name: 'Mint Pop', blurb: 'Pastel body, bubble-gum keys', dark: false,
    colors: { bg: '208 238 224', panel: '243 252 247', raised: '190 226 208', edge: '20 58 46', line: '160 206 186', ink: '20 58 46', mute: '78 120 104',
      accent: '255 104 148', onaccent: '54 8 26', accent2: '92 118 255', accent3: '255 190 60', lcd: '178 212 188', lcdink: '18 50 34', ok: '18 140 90', bad: '208 44 70' }
  },
  {
    id: 'atomic', name: 'Atomic', blurb: 'See-through purple, lime keys', dark: true,
    colors: { bg: '40 22 74', panel: '58 34 104', raised: '80 48 138', edge: '16 7 34', line: '104 70 168', ink: '246 240 255', mute: '190 172 224',
      accent: '186 255 62', onaccent: '22 40 0', accent2: '255 122 222', accent3: '90 220 255', lcd: '156 196 124', lcdink: '22 36 14', ok: '150 255 120', bad: '255 110 130' }
  },
  {
    id: 'mono', name: 'Ink & Paper', blurb: 'High contrast black on white', dark: false,
    colors: { bg: '255 255 255', panel: '255 255 255', raised: '238 238 238', edge: '0 0 0', line: '200 200 200', ink: '0 0 0', mute: '84 84 84',
      accent: '255 222 0', onaccent: '0 0 0', accent2: '0 0 0', accent3: '0 90 255', lcd: '236 236 226', lcdink: '0 0 0', ok: '0 120 60', bad: '200 0 30' }
  }
]

export const themeById = (id: string) => THEMES.find((t) => t.id === id)

/** Resolve a saved choice ("system" follows the device) to a concrete theme. */
export function resolveTheme(choice: string, systemDark: boolean): Theme {
  // Choices saved by earlier versions.
  if (choice === 'dark') choice = 'graphite'
  if (choice === 'light') choice = 'cream'
  return themeById(choice) ?? (systemDark ? THEMES[0] : THEMES[1])
}

import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/inter'
import '@fontsource-variable/bricolage-grotesque'
import '@fontsource-variable/jetbrains-mono'
import '../index.css'
import { applyTheme } from '../store'
import Landing from './Landing'

// Use the colourway the visitor picked in the web app, if any.
let theme = 'graphite'
try {
  theme = JSON.parse(localStorage.getItem('settings') ?? '{}').theme ?? theme
} catch {
  /* no saved settings */
}
applyTheme(theme)

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Landing />
  </StrictMode>
)

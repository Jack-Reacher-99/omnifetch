import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { useStore } from './store'
import '@fontsource-variable/inter'
import '@fontsource-variable/bricolage-grotesque'
import '@fontsource-variable/jetbrains-mono'
import './index.css'

async function boot() {
  // Electron's preload script provides window.api. Without it we are inside the Android app.
  if (!window.api && __TARGET__ === 'web') {
    const { createWebApi } = await import('./webApi')
    window.api = createWebApi()
    document.documentElement.classList.add('web')
  } else if (!window.api) {
    const { createMobileApi, onSharedText } = await import('./mobileApi')
    window.api = createMobileApi()
    document.documentElement.classList.add('mobile')
    onSharedText((text) => useStore.setState({ shared: text, page: 'download' }))
  }
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>
  )
}

void boot()

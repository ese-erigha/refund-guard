import '@fontsource-variable/dm-sans/opsz.css'
import './index.css'

import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

import { App } from './app.tsx'

const root = document.getElementById('root')
if (!root) throw new Error('The root element is missing.')

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

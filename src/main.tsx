import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { hydrateSampleCatalogFromCache } from './audio/sampleCatalog'
import { readHint } from './components/auth/sessionHint'

// Sessão anterior: os samples do usuário já valem antes de a API responder (uso offline).
if (readHint()) hydrateSampleCatalogFromCache()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

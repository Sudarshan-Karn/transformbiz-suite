import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { createApp } from '@tb/core'
import { ALL_MODULES } from '@tb/modules'
const App = createApp({ ns: 'crm-360', modules: ALL_MODULES, suite: true })

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>)

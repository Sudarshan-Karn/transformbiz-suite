import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { createApp } from '@tb/core'
import { kpi } from '@tb/modules'
const App = createApp({ ns: 'kpi-tracker-v3', modules: [kpi] })

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>)

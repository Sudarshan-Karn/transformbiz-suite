import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { createApp } from '@tb/core'
import { workflow } from '@tb/modules'
const App = createApp({ ns: 'workflow-automation-v3', modules: [workflow] })

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>)

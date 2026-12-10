import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { createApp } from '@tb/core'
import { sales } from '@tb/modules'
const App = createApp({ ns: 'sales-workflow', modules: [sales] })

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>)

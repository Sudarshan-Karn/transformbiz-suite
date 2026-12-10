import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { createApp } from '@tb/core'
import { inventory } from '@tb/modules'
const App = createApp({ ns: 'inventory', modules: [inventory] })

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>)

import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { createApp } from '@tb/core'
import { delegation } from '@tb/modules'
const App = createApp({ ns: 'delegation-v2', modules: [delegation] })

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>)

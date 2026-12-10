import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { createApp } from '@tb/core'
import { procurement } from '@tb/modules'
const App = createApp({ ns: 'procurement', modules: [procurement] })

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>)

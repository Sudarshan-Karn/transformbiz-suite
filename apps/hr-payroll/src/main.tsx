import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { createApp } from '@tb/core'
import { payroll } from '@tb/modules'
const App = createApp({ ns: 'hr-payroll-v2', modules: [payroll] })

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>)

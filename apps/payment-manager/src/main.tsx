import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { createApp } from '@tb/core'
import { payments } from '@tb/modules'
import { CollectionsDesk } from '@tb/modules/src/desks'

payments.home = CollectionsDesk
const App = createApp({ ns: 'payment-manager', modules: [payments] })

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>)

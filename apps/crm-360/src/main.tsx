import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { createApp } from '@tb/core'
import { ALL_MODULES, sales, payments } from '@tb/modules'
import { SalesDesk, CollectionsDesk, CrmHome } from '@tb/modules/src/desks'

// Sales and Payments open on their own landing pages, with key metrics, alerts and a timeline.
sales.home = SalesDesk
payments.home = CollectionsDesk
const opts = { ns: 'crm-360', modules: ALL_MODULES, suite: true, home: CrmHome }
const App = createApp(opts)

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>)

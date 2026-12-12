import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { createApp } from '@tb/core'
import { ALL_MODULES, sales, payments } from '@tb/modules'
import { SalesDesk, CollectionsDesk, CrmHome } from '@tb/modules/src/desks'
import { customers } from '@tb/modules/src/common'
import { customerImporter } from '@tb/modules/src/crm-import'
import { contacts } from '@tb/modules/src/crm-data'

// Sales and Payments open on their own landing pages, with key metrics, alerts and a timeline.
sales.home = SalesDesk
payments.home = CollectionsDesk
// Bring customers in from Bigin, Zoho, Tally or a spreadsheet, leaving out anyone already on the list.
customers.importer ??= customerImporter
// Several people per customer (owner, buyer, accounts), each one tap away on Customer 360.
if (!sales.entities.some((e) => e.key === 'contacts')) sales.entities.push(contacts)
const opts = { ns: 'crm-360', modules: ALL_MODULES, suite: true, home: CrmHome }
const App = createApp(opts)

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>)

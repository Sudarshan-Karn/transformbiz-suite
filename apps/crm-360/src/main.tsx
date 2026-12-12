import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { createApp } from '@tb/core'
import { ALL_MODULES, sales, payments } from '@tb/modules'
import { SalesDesk, CollectionsDesk, CrmHome } from '@tb/modules/src/desks'
import { customers } from '@tb/modules/src/common'
import { customerImporter } from '@tb/modules/src/crm-import'
import { contacts } from '@tb/modules/src/crm-data'
import { applyCustomFields } from '@tb/modules/src/crm-fields'
import { CustomerReports } from '@tb/modules/src/crm-reports'

// Sales and Payments open on their own landing pages, with key metrics, alerts and a timeline.
sales.home = SalesDesk
payments.home = CollectionsDesk
// Bring customers in from Bigin, Zoho, Tally or a spreadsheet, leaving out anyone already on the list.
customers.importer ??= customerImporter
// Tags on customers (e.g. VIP, Pune, Export), used to filter, save views and export lists on Customer 360.
if (!customers.fields.some((f) => f.key === 'tags')) customers.fields.push({ key: 'tags', label: 'Tags', type: 'text', hint: 'Separate tags with commas, e.g. VIP, Export' })
// Your own customer fields (region, anniversary, account manager...), added on Customer 360.
applyCustomFields(customers)
// Several people per customer (owner, buyer, accounts), each one tap away on Customer 360.
if (!sales.entities.some((e) => e.key === 'contacts')) sales.entities.push(contacts)
// Customer reports: top customers, sales by city, type or tag, new and lapsed customers.
if (sales.pages && !sales.pages.some((p) => p.path === 'customer-reports')) sales.pages.push({ path: 'customer-reports', label: 'Customer reports', icon: 'trend', element: <CustomerReports /> })
const opts = { ns: 'crm-360', modules: ALL_MODULES, suite: true, home: CrmHome }
const App = createApp(opts)

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>)

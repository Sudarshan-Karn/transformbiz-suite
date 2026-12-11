import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { createApp } from '@tb/core'
import { sales } from '@tb/modules'
import { SalesDesk } from '@tb/modules/src/desks'
import { PublicLeadForm, FORM_HOST, formIdFromPath } from '@tb/modules/src/sales-forms'

sales.home = SalesDesk
const App = createApp({ ns: 'sales-workflow', modules: [sales] })
// Website enquiry forms are served at /form/<id> with no sign-in, so a website can link to them or embed them.
FORM_HOST.on = true
const formId = formIdFromPath(window.location.pathname)

createRoot(document.getElementById('root')!).render(<StrictMode>{formId ? <PublicLeadForm id={formId} accent={sales.accent} /> : <App />}</StrictMode>)

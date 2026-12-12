// Numbers 360 CRM (customer list and activities); offered through Sales offers to the KPI tracker. Add one here and it appears in the tracker's "From your modules" page.
import type { MetricDef } from '@tb/core'
import { inR } from './metric-kit'

export const CRM_METRICS: MetricDef[] = [
  { id: 'crm.activeCustomers', group: '360 CRM', label: 'Active customers', unit: 'Customers', category: 'Customer', frequency: 'Monthly', flow: false, needs: ['customers'], hint: 'Customers marked Active on the customer list.',
    calc: (g) => g('customers').filter((c) => c.status !== 'Inactive').length },
  { id: 'crm.activities', group: '360 CRM', label: 'Customer calls and visits logged', unit: 'Activities', category: 'Customer', frequency: 'Weekly', flow: true, needs: ['activities'], hint: 'Calls, meetings and visits logged against customers in the period.',
    calc: (g, a, b) => g('activities').filter((x) => inR(x.date, a, b)).length },
]

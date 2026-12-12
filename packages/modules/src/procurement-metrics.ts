// Numbers Procurement offers to the KPI tracker. Add one here and it appears in the tracker's "From your modules" page.
import type { MetricDef } from '@tb/core'
import { inR, sum, lakh, avg, today } from './metric-kit'

export const PROCUREMENT_METRICS: MetricDef[] = [
  { id: 'procurement.ordered', label: 'Purchases ordered', unit: '₹ Lakh', category: 'Operations', frequency: 'Monthly', flow: true, needs: ['purchaseOrders'], hint: 'Purchase orders dated in the period, GST included; drafts and cancelled orders left out.',
    calc: (g, a, b) => lakh(sum(g('purchaseOrders').filter((p) => !['Draft', 'Cancelled'].includes(p.status) && inR(p.date, a, b)), 'total')) },
  { id: 'procurement.late', label: 'Supplier orders running late', unit: 'Orders', low: true, category: 'Operations', frequency: 'Daily', flow: false, needs: ['purchaseOrders'], hint: 'Orders sent to suppliers that are past their expected date.',
    calc: (g) => g('purchaseOrders').filter((p) => p.status === 'Ordered' && p.expected && String(p.expected) < today()).length },
  { id: 'procurement.requests', label: 'Purchase requests waiting', unit: 'Requests', low: true, category: 'Operations', frequency: 'Weekly', flow: false, needs: ['requisitions'], hint: 'Requests not yet approved.',
    calc: (g) => g('requisitions').filter((r) => r.status === 'Requested').length },
  { id: 'procurement.onTime', label: 'Supplier on-time delivery', unit: '%', category: 'Operations', frequency: 'Monthly', flow: false, needs: ['vendors'], hint: 'Average on-time score across suppliers.',
    calc: (g) => avg(g('vendors'), 'onTime') },
  { id: 'procurement.tdsToDeposit', label: 'TDS still to deposit', unit: '₹ Lakh', low: true, category: 'Finance', frequency: 'Monthly', flow: false, needs: ['purchaseOrders'], hint: 'Tax deducted from supplier payments that has not yet been deposited with the government.',
    calc: (g) => lakh(sum(g('purchaseOrders').filter((p) => p.status === 'Paid' && +p.tds > 0 && !p.tdsChallan), 'tds')) },
]

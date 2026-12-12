// Numbers Payments offers to the KPI tracker. Add one here and it appears in the tracker's "From your modules" page.
import type { MetricDef } from '@tb/core'
import { inR, sum, lakh, pct } from './metric-kit'

export const PAYMENTS_METRICS: MetricDef[] = [
  { id: 'payments.invoiced', label: 'Sales invoiced', unit: '₹ Lakh', category: 'Finance', frequency: 'Weekly', flow: true, needs: ['invoices'], hint: 'Invoice totals, GST included, dated in the period.',
    calc: (g, a, b) => lakh(sum(g('invoices').filter((i) => inR(i.date, a, b)), 'total')) },
  { id: 'payments.collected', label: 'Money collected', unit: '₹ Lakh', category: 'Finance', frequency: 'Weekly', flow: true, needs: ['payments'], hint: 'Payments received from customers in the period.',
    calc: (g, a, b) => lakh(sum(g('payments').filter((p) => inR(p.date, a, b)), 'amount')) },
  { id: 'payments.outstanding', label: 'Money still to collect', unit: '₹ Lakh', low: true, category: 'Finance', frequency: 'Weekly', flow: false, needs: ['invoices'], hint: 'Unpaid balance across every invoice.',
    calc: (g) => lakh(sum(g('invoices'), 'balance')) },
  { id: 'payments.overdue', label: 'Overdue money', unit: '₹ Lakh', low: true, category: 'Finance', frequency: 'Weekly', flow: false, needs: ['invoices'], hint: 'Unpaid balance on invoices past their due date.',
    calc: (g) => lakh(sum(g('invoices').filter((i) => i.status === 'Overdue'), 'balance')) },
  { id: 'payments.collectionRate', label: 'Share of invoiced money collected', unit: '%', category: 'Finance', frequency: 'Monthly', flow: true, needs: ['invoices'], hint: 'For invoices dated in the period, how much of their total has been paid.',
    calc: (g, a, b) => { const rs = g('invoices').filter((i) => inR(i.date, a, b)); return pct(sum(rs, 'paid'), sum(rs, 'total')) } },
  { id: 'payments.bounced', label: 'Bounced cheques', unit: 'Cheques', low: true, category: 'Finance', frequency: 'Monthly', flow: true, needs: ['cheques'], hint: 'Cheques returned by the bank in the period.',
    calc: (g, a, b) => g('cheques').filter((c) => c.status === 'Bounced' && inR(c.returnedOn, a, b)).length },
]

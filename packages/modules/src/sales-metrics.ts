// Numbers Sales offers to the KPI tracker. Add one here and it appears in the tracker's "From your modules" page.
import type { MetricDef } from '@tb/core'
import { inR, sum, lakh, pct, today } from './metric-kit'

export const SALES_METRICS: MetricDef[] = [
  { id: 'sales.wonValue', label: 'Deals won', unit: '₹ Lakh', category: 'Sales', frequency: 'Weekly', flow: true, needs: ['leads'], hint: 'Value of deals marked Won in the period.',
    calc: (g, a, b) => lakh(sum(g('leads').filter((l) => l.stage === 'Won' && inR(l.closedOn, a, b)), 'value')) },
  { id: 'sales.wonCount', label: 'Number of deals won', unit: 'Deals', category: 'Sales', frequency: 'Weekly', flow: true, needs: ['leads'], hint: 'Deals marked Won in the period.',
    calc: (g, a, b) => g('leads').filter((l) => l.stage === 'Won' && inR(l.closedOn, a, b)).length },
  { id: 'sales.winRate', label: 'Win rate', unit: '%', category: 'Sales', frequency: 'Monthly', flow: true, needs: ['leads'], hint: 'Deals won out of deals closed (won or lost) in the period.',
    calc: (g, a, b) => { const c = g('leads').filter((l) => ['Won', 'Lost'].includes(l.stage) && inR(l.closedOn, a, b)); return pct(c.filter((l) => l.stage === 'Won').length, c.length) } },
  { id: 'sales.newLeads', label: 'New leads', unit: 'Leads', category: 'Sales', frequency: 'Weekly', flow: true, needs: ['leads'], hint: 'Leads created in the period.',
    calc: (g, a, b) => g('leads').filter((l) => inR(l.createdOn, a, b)).length },
  { id: 'sales.pipeline', label: 'Open pipeline', unit: '₹ Lakh', category: 'Sales', frequency: 'Weekly', flow: false, needs: ['leads'], hint: 'Value of every deal not yet won or lost.',
    calc: (g) => lakh(sum(g('leads').filter((l) => !['Won', 'Lost'].includes(l.stage)), 'value')) },
  { id: 'sales.weighted', label: 'Weighted sales forecast', unit: '₹ Lakh', category: 'Sales', frequency: 'Weekly', flow: false, needs: ['leads'], hint: 'Open deals, each counted at its stage\'s chance of winning.',
    calc: (g) => lakh(sum(g('leads').filter((l) => !['Won', 'Lost'].includes(l.stage)), 'weighted')) },
  { id: 'sales.quotes', label: 'Quotations sent', unit: 'Quotes', category: 'Sales', frequency: 'Weekly', flow: true, needs: ['quotations'], hint: 'Quotations dated in the period, drafts left out.',
    calc: (g, a, b) => g('quotations').filter((q) => q.status !== 'Draft' && inR(q.date, a, b)).length },
  { id: 'sales.lateFollowUps', label: 'Overdue follow-ups', unit: 'Follow-ups', low: true, category: 'Sales', frequency: 'Daily', flow: false, needs: ['followUps'], hint: 'Follow-ups still open after their due date.',
    calc: (g) => g('followUps').filter((f) => f.status === 'Overdue' || (f.status === 'Open' && String(f.dueDate ?? '9') < today())).length },
]

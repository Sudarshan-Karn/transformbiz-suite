// Numbers Delegation offers to the KPI tracker. Add one here and it appears in the tracker's "From your modules" page.
import type { MetricDef } from '@tb/core'
import { inR, pct, avg, today } from './metric-kit'

export const DELEGATION_METRICS: MetricDef[] = [
  { id: 'delegation.onTime', label: 'Tasks finished on time', unit: '%', category: 'HR', frequency: 'Weekly', flow: true, needs: ['delegations'], hint: 'Tasks completed in the period by their due date.',
    calc: (g, a, b) => { const d = g('delegations').filter((t) => t.status === 'Completed' && inR(t.doneOn, a, b)); return pct(d.filter((t) => !t.dueDate || String(t.doneOn) <= String(t.dueDate)).length, d.length) } },
  { id: 'delegation.overdue', label: 'Overdue tasks', unit: 'Tasks', low: true, category: 'HR', frequency: 'Daily', flow: false, needs: ['delegations'], hint: 'Open tasks past their due date.',
    calc: (g) => g('delegations').filter((t) => !['Completed', 'Rejected'].includes(t.status) && t.dueDate && String(t.dueDate) < today()).length },
  { id: 'delegation.approvals', label: 'Approvals waiting', unit: 'Requests', low: true, category: 'Finance', frequency: 'Daily', flow: false, needs: ['approvals'], hint: 'Approval requests not yet decided.',
    calc: (g) => g('approvals').filter((x) => x.status === 'Pending').length },
  { id: 'delegation.checklist', label: 'Checklist score', unit: '%', category: 'HR', frequency: 'Weekly', flow: false, needs: ['checklists'], hint: 'Average score across recurring checklist tasks.',
    calc: (g) => avg(g('checklists'), 'score') },
]

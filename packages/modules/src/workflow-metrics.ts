// Numbers Workflows offers to the KPI tracker. Add one here and it appears in the tracker's "From your modules" page.
import type { MetricDef } from '@tb/core'
import { inR, sum, pct } from './metric-kit'

export const WORKFLOW_METRICS: MetricDef[] = [
  { id: 'workflow.successRate', label: 'Automation success rate', unit: '%', category: 'Operations', frequency: 'Weekly', flow: true, needs: ['runs'], hint: 'Runs that succeeded, or failed and were then fixed, out of all runs started in the period.',
    calc: (g, a, b) => { const rs = g('runs').filter((r) => r.status !== 'Running' && inR(r.startedAt, a, b)); return pct(rs.filter((r) => r.status === 'Success' || r.status === 'Resolved').length, rs.length) } },
  { id: 'workflow.failed', label: 'Failed automation runs', unit: 'Runs', low: true, category: 'Operations', frequency: 'Daily', flow: true, needs: ['runs'], hint: 'Runs that failed in the period and are not fixed yet.',
    calc: (g, a, b) => g('runs').filter((r) => r.status === 'Failed' && inR(r.startedAt, a, b)).length },
  { id: 'workflow.hoursSaved', label: 'Hours saved by automation', unit: 'Hours', category: 'Operations', frequency: 'Monthly', flow: false, needs: ['workflows'], hint: 'Hours saved across active workflows.',
    calc: (g) => Math.round(sum(g('workflows').filter((w) => w.status === 'Active'), 'hoursSaved')) },
]

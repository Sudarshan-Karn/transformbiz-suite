// Numbers Inventory offers to the KPI tracker. Add one here and it appears in the tracker's "From your modules" page.
import type { MetricDef } from '@tb/core'
import { inR, sum, lakh, today, iso } from './metric-kit'

export const INVENTORY_METRICS: MetricDef[] = [
  { id: 'inventory.stockValue', label: 'Stock value', unit: '₹ Lakh', category: 'Operations', frequency: 'Weekly', flow: false, needs: ['products'], hint: 'Stock on hand at cost.',
    calc: (g) => lakh(sum(g('products'), 'stockValue')) },
  { id: 'inventory.lowStock', label: 'Items at or below reorder level', unit: 'Items', low: true, category: 'Operations', frequency: 'Daily', flow: false, needs: ['products'], hint: 'Items marked Low Stock or Out of Stock.',
    calc: (g) => g('products').filter((p) => p.status === 'Low Stock' || p.status === 'Out of Stock').length },
  { id: 'inventory.outOfStock', label: 'Items out of stock', unit: 'Items', low: true, category: 'Operations', frequency: 'Daily', flow: false, needs: ['products'], hint: 'Items with nothing left.',
    calc: (g) => g('products').filter((p) => p.status === 'Out of Stock').length },
  { id: 'inventory.dispatched', label: 'Units dispatched', unit: 'Units', category: 'Operations', frequency: 'Daily', flow: true, needs: ['stockMovements'], hint: 'Units that went out of the stock room in the period.',
    calc: (g, a, b) => sum(g('stockMovements').filter((m) => m.type === 'Outbound' && inR(m.date, a, b)), 'qty') },
  { id: 'inventory.expiring', label: 'Batches expiring within 30 days', unit: 'Batches', low: true, category: 'Operations', frequency: 'Weekly', flow: false, needs: ['stockLevels'], hint: 'Batches with stock left that expire in the next 30 days.',
    calc: (g) => { const t = today(), end = new Date(t + 'T00:00:00Z'); end.setUTCDate(end.getUTCDate() + 30); const lim = iso(end); return g('stockLevels').filter((s) => +s.qty > 0 && s.expiry && String(s.expiry) >= t && String(s.expiry) <= lim).length } },
]

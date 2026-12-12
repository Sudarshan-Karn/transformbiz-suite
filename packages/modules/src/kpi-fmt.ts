// Small shared helpers for the KPI tracker's screens, kept apart so screens can share them without importing each other.
type K = Record<string, any>
export const fmtK = (k: K, v: number) => (String(k.unit).startsWith('₹') ? `₹${Number(v).toLocaleString('en-IN')}${String(k.unit).slice(1)}` : `${Number(v).toLocaleString('en-IN')}${k.unit ? (k.unit === '%' ? '%' : ' ' + k.unit) : ''}`)
export const explore = (id: string) => `/m/kpi/p/explore?k=${id}`

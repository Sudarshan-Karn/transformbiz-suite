import type { Rng, Tone, Row, Field, Line } from './types'

export const cn = (...a: (string | false | null | undefined)[]) => a.filter(Boolean).join(' ')

export function makeRng(seed: number): Rng {
  let s = seed >>> 0
  const next = () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const iso = (off: number) => {
    const d = new Date()
    d.setHours(12, 0, 0, 0)
    d.setDate(d.getDate() + off)
    return d.toISOString().slice(0, 10)
  }
  return {
    next,
    int: (a, b) => a + Math.floor(next() * (b - a + 1)),
    pick: (arr) => arr[Math.floor(next() * arr.length)],
    chance: (p) => next() < p,
    day: iso,
    dayBetween: (from, to) => iso(from + Math.floor(next() * (to - from + 1))),
    money: (a, b, step = 100) => Math.round((a + next() * (b - a)) / step) * step,
  }
}

const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 })
export const money = (n: number) => inr.format(Math.round(n || 0))
export function moneyCompact(n: number) {
  const v = Math.abs(n || 0)
  const sign = n < 0 ? '-' : ''
  if (v >= 1e7) return `${sign}₹${(v / 1e7).toFixed(2).replace(/\.?0+$/, '')}Cr`
  if (v >= 1e5) return `${sign}₹${(v / 1e5).toFixed(2).replace(/\.?0+$/, '')}L`
  if (v >= 1e3) return `${sign}₹${(v / 1e3).toFixed(1).replace(/\.0$/, '')}K`
  return `${sign}₹${Math.round(v)}`
}
export const num = (n: number) => new Intl.NumberFormat('en-IN').format(Math.round((n || 0) * 100) / 100)
export function fmtDate(s?: string) {
  if (!s) return '—'
  const d = new Date(s + (s.length === 10 ? 'T12:00:00' : ''))
  if (isNaN(+d)) return s
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
}
export function fmtTime(s?: string) {
  if (!s) return ''
  const d = new Date(s)
  return d.toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
}
export const todayISO = () => new Date().toISOString().slice(0, 10)
export const daysBetween = (a: string, b: string) =>
  Math.round((+new Date(b + 'T12:00:00') - +new Date(a + 'T12:00:00')) / 86400000)

const GOOD = /^(paid|completed|complete|done|delivered|active|won|approved|accepted|connected|success|valid|matched|on track|in stock|present|filed|received|resolved|running|cleared|replied|reimbursed|savings|processed|current|on time|valid|fresh|up)$/i
const WARN = /^(pending|draft|in progress|partial|partially|at risk|low stock|review|scheduled|awaiting approval|medium|proposal|expiring|half day|reorder|on hold|open|planned|sent|new|ordered|at market|1-30|invoiced)$/i
const BAD = /^(overdue|rejected|cancelled|lost|failed|off track|out of stock|absent|expired|late|disconnected|unmatched|urgent|high|90\+|critical|overpaying|breakdown|inactive|resigned)$/i
const INFO = /^(approved l1|contacted|qualified|in transit|booked|l1|l2|l3|casual|negotiation|acknowledged|31-60|61-90|low|manual|processing)$/i
export function toneOf(v: any): Tone {
  const s = String(v ?? '').trim()
  if (BAD.test(s)) return 'red'
  if (GOOD.test(s)) return 'green'
  if (WARN.test(s)) return 'amber'
  if (INFO.test(s)) return 'blue'
  return 'slate'
}

export function fieldDisplay(f: Field, v: any): string {
  if (v === undefined || v === null || v === '') return '—'
  switch (f.type) {
    case 'money': return money(Number(v))
    case 'number': return num(Number(v))
    case 'percent': return `${num(Number(v))}%`
    case 'date': return fmtDate(String(v))
    case 'boolean': return v ? 'Yes' : 'No'
    case 'lines': { const n = Array.isArray(v) ? v.length : 0; return `${n} ${n === 1 ? 'item' : 'items'}` }
    default: return String(v)
  }
}

export function aggregate(rows: Row[], agg: 'count' | 'sum' | 'avg', field?: string): number {
  if (agg === 'count') return rows.length
  const vals = rows.map((r) => Number(r[field!]) || 0)
  const sum = vals.reduce((a, b) => a + b, 0)
  return agg === 'sum' ? sum : vals.length ? sum / vals.length : 0
}

export function toCSV(rows: Row[], fields: Field[]): string {
  const flat = (v: any) => (Array.isArray(v) ? v.map((l: Line) => `${l.item} x${l.qty} @${l.rate} (HSN ${l.hsn}, GST ${l.gstRate}%)`).join('; ') : v)
  const esc = (v: any) => `"${String(flat(v) ?? '').replace(/"/g, '""')}"`
  const head = fields.map((f) => esc(f.label)).join(',')
  const body = rows.map((r) => fields.map((f) => esc(r[f.key])).join(',')).join('\n')
  return head + '\n' + body
}

export function download(name: string, text: string, type = 'text/csv') {
  const url = URL.createObjectURL(new Blob([text], { type }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  URL.revokeObjectURL(url)
}

export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
export function lastMonths(n: number): { key: string; label: string }[] {
  const out = []
  const d = new Date()
  d.setDate(1)
  for (let i = n - 1; i >= 0; i--) {
    const x = new Date(d.getFullYear(), d.getMonth() - i, 1)
    out.push({ key: `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}`, label: MONTHS[x.getMonth()] })
  }
  return out
}

export const NAMES = ['Aarav Sharma','Priya Nair','Rohan Mehta','Sneha Iyer','Vikram Singh','Anjali Gupta','Karan Malhotra','Divya Reddy','Imran Shaikh','Neha Kapoor','Suresh Patel','Pooja Joshi','Arjun Verma','Meera Desai','Rahul Bansal','Farah Khan','Manish Agarwal','Kavita Rao']
export const CITIES = ['Mumbai','Delhi','Bengaluru','Chennai','Pune','Ahmedabad','Surat','Jaipur','Kolkata','Hyderabad','Ludhiana','Coimbatore']
export const COMPANY_A = ['Shree','Om','Balaji','Jai','Sai','Bharat','Kisan','Ganga','Rajesh','Mahalaxmi','Star','Royal','Prime','Apex','Navjeevan']
export const COMPANY_B = ['Traders','Industries','Enterprises','Exports','Polymers','Textiles','Engineering','Foods','Agro','Plastics','Metals','Packaging','Logistics','Chemicals']

/* ───────────── GST ───────────── */
/** The demo seller: TransformBiz Demo Pvt. Ltd., Maharashtra (state code 27). */
/** Your business on invoices. The demo sites show a sample company; a buyer's own system starts blank and fills from setup and Settings. */
export const SELLER = (import.meta as any).env?.VITE_TB_MODE === 'cloud'
  ? { name: '', address: '', gstin: '', state: '' }
  : { name: 'TransformBiz Demo Pvt. Ltd.', address: '12, Business Park, Mumbai 400001', gstin: '27ABCDE1234F1Z5', state: '27' }
export const GST_RATES = [0, 5, 18, 40]

export interface GstTotals { taxable: number; cgst: number; sgst: number; igst: number; tax: number; total: number; interState: boolean }
/** Taxable value and tax split for a set of lines. Same state as the seller → CGST + SGST; other state → IGST. */
export function gstTotals(lines: Line[] | undefined, buyerGstin?: string): GstTotals {
  const ls = Array.isArray(lines) ? lines : []
  const interState = !!buyerGstin && /^\d{2}/.test(buyerGstin) && buyerGstin.slice(0, 2) !== SELLER.state
  let taxable = 0, tax = 0
  for (const l of ls) { const v = (+l.qty || 0) * (+l.rate || 0); taxable += v; tax += (v * (+l.gstRate || 0)) / 100 }
  taxable = Math.round(taxable); tax = Math.round(tax)
  const cgst = interState ? 0 : Math.round(tax / 2), sgst = interState ? 0 : tax - cgst, igst = interState ? tax : 0
  return { taxable, cgst, sgst, igst, tax, total: taxable + tax, interState }
}

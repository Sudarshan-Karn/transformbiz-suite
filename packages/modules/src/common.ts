import type { Entity } from '@tb/core'
import { COMPANY_A, COMPANY_B, CITIES, NAMES, daysBetween, todayISO, makeRng } from '@tb/core'
import { f, N, id, A } from './h'

const phone = (r: ReturnType<typeof makeRng>) => `+91 9${r.int(100, 999)}${r.int(10, 99)}${r.int(100, 999)}`.replace(/(\d{5})(\d{5})$/, '$1 $2')
const slug = (s: string) => s.toLowerCase().replace(/[^a-z]+/g, '')

export const employees: Entity = {
  key: 'employees', label: 'Employee', plural: 'Employees', icon: 'users', description: 'Your people directory, shared across every module.',
  titleField: 'name', subtitleField: 'designation', autoCode: { field: 'code', prefix: 'EMP-', pad: 3 },
  fields: [
    f.code('code', 'Emp ID'), f.text('name', 'Full name', { required: true }), f.text('designation', 'Designation', { required: true }),
    f.sel('department', 'Department', ['Operations', 'Sales', 'Accounts', 'HR', 'Production', 'Warehouse'], { filter: true, required: true }),
    f.email('email', 'Email'), f.phone('phone', 'Phone'), f.date('joinDate', 'Date of joining'), f.money('salary', 'Monthly CTC', { required: true }),
    f.sel('status', 'Status', ['Active', 'On Leave', 'Resigned'], { tabs: true }),
  ],
  seed: (r) => A(N.employees).map((i) => {
    const dept = ['Operations', 'Sales', 'Accounts', 'HR', 'Production', 'Warehouse'][i % 6]
    const des: Record<string, string[]> = { Operations: ['Operations Manager', 'Logistics Executive'], Sales: ['Sales Manager', 'Sales Executive'], Accounts: ['Accountant', 'Accounts Executive'], HR: ['HR Manager', 'HR Executive'], Production: ['Production Supervisor', 'Machine Operator'], Warehouse: ['Warehouse Lead', 'Store Keeper'] }
    return { name: NAMES[i], designation: des[dept][i < 6 ? 0 : 1], department: dept, email: `${slug(NAMES[i].split(' ')[0])}@demo.transformbiz.in`, phone: phone(r), joinDate: r.day(-r.int(120, 1500)), salary: r.money(18000, 95000, 500), status: i === 9 ? 'On Leave' : 'Active' }
  }),
}

export const customers: Entity = {
  key: 'customers', label: 'Customer', plural: 'Customers', icon: 'building', description: 'Every buyer in one place, shared by Sales, Billing and Payments.',
  titleField: 'name', subtitleField: 'city', autoCode: { field: 'code', prefix: 'CUS-', pad: 3 },
  fields: [
    f.code('code', 'Code'), f.text('name', 'Business name', { required: true }), f.text('contact', 'Contact person'), f.phone('phone', 'Phone'), f.email('email', 'Email'),
    f.text('city', 'City', { required: true }), f.text('gstin', 'GSTIN', { hideInTable: true }),
    f.sel('type', 'Type', ['Retail', 'Wholesale', 'Distributor', 'Export'], { filter: true }), f.money('creditLimit', 'Credit limit'),
    f.sel('status', 'Status', ['Active', 'Inactive'], { tabs: true }),
  ],
  seed: (r) => A(N.customers).map((i) => {
    const name = `${COMPANY_A[i % 15]} ${COMPANY_B[(i * 3 + 1) % 14]}`
    return { name, contact: NAMES[(i + 5) % 18], phone: phone(r), email: `accounts@${slug(name)}.in`, city: CITIES[i % 12], gstin: `${r.int(10, 36)}ABCDE${r.int(1000, 9999)}F1Z${r.int(1, 9)}`, type: r.pick(['Retail', 'Wholesale', 'Distributor', 'Export']), creditLimit: r.money(100000, 1500000, 50000), status: i === 11 ? 'Inactive' : 'Active' }
  }),
}

export const vendors: Entity = {
  key: 'vendors', label: 'Supplier', plural: 'Suppliers', icon: 'truck', description: 'Supplier master with live performance scorecards.',
  titleField: 'name', subtitleField: 'city', autoCode: { field: 'code', prefix: 'SUP-', pad: 3 },
  fields: [
    f.code('code', 'Code'), f.text('name', 'Supplier', { required: true }), f.text('contact', 'Contact person'), f.phone('phone', 'Phone'), f.text('city', 'City', { required: true }),
    f.sel('category', 'Category', ['Raw Material', 'Packaging', 'Logistics', 'Services', 'Machinery'], { filter: true, required: true }),
    f.pct('onTime', 'On-time delivery %'), f.pct('quality', 'Quality %'), f.calc('score', 'Score', 'percent'),
    f.calc('tier', 'Tier', 'select', { options: ['Preferred', 'Approved', 'Watchlist'], tabs: true }),
  ],
  compute: (v) => { const s = Math.round(((+v.onTime || 0) + (+v.quality || 0)) / 2); return { score: s, tier: s >= 90 ? 'Preferred' : s >= 80 ? 'Approved' : 'Watchlist' } },
  seed: (r) => A(N.vendors).map((i) => ({
    name: `${COMPANY_A[(i + 7) % 15]} ${COMPANY_B[(i * 5 + 2) % 14]}`, contact: NAMES[(i + 9) % 18], phone: phone(r), city: CITIES[(i + 3) % 12],
    category: ['Raw Material', 'Packaging', 'Logistics', 'Services', 'Machinery'][i % 5], onTime: r.int(68, 99), quality: r.int(72, 99),
  })),
}

export const products: Entity = {
  key: 'products', label: 'Product', plural: 'Products & Stock', icon: 'package', description: 'Items, stock levels and reorder points across locations.',
  titleField: 'name', subtitleField: 'sku', autoCode: { field: 'sku', prefix: 'SKU-', pad: 4 }, defaultSort: { key: 'status', dir: 'desc' },
  fields: [
    f.code('sku', 'SKU'), f.text('name', 'Item name', { required: true }),
    f.sel('category', 'Category', ['Raw Material', 'Finished Goods', 'Packaging', 'Spares', 'Consumables'], { filter: true, required: true }),
    f.sel('unit', 'Unit', ['Nos', 'Kg', 'Ltr', 'Mtr', 'Box'], { hideInTable: true }),
    f.sel('location', 'Primary location', ['Mumbai WH', 'Delhi WH', 'Pune Plant'], { filter: true }),
    f.num('stock', 'In stock', { required: true }), f.num('reorderLevel', 'Reorder level', { required: true, hint: 'Alert fires when stock falls to this level' }),
    f.money('cost', 'Cost / unit'), f.money('price', 'Sale price', { hideInTable: true }),
    f.calc('stockValue', 'Stock value', 'money'),
    f.calc('status', 'Status', 'select', { options: ['In Stock', 'Low Stock', 'Out of Stock'], tabs: true }),
  ],
  compute: (p) => { const s = +p.stock || 0, lv = +p.reorderLevel || 0; return { stockValue: s * (+p.cost || 0), status: s <= 0 ? 'Out of Stock' : s <= lv ? 'Low Stock' : 'In Stock' } },
  stats: [
    { label: 'Total SKUs', agg: 'count' }, { label: 'Stock value', agg: 'sum', field: 'stockValue', format: 'money' },
    { label: 'Low stock', agg: 'count', where: (r) => r.status === 'Low Stock' }, { label: 'Out of stock', agg: 'count', where: (r) => r.status === 'Out of Stock' },
  ],
  seed: (r) => {
    const items: [string, string, string, number][] = [['Cotton Yarn 40s', 'Raw Material', 'Kg', 380], ['HDPE Granules', 'Raw Material', 'Kg', 112], ['Corrugated Box 5-ply', 'Packaging', 'Nos', 38], ['Steel Sheet 2mm', 'Raw Material', 'Kg', 74], ['Industrial Adhesive 20L', 'Consumables', 'Ltr', 1450], ['Packing Tape 48mm', 'Packaging', 'Nos', 46], ['Bearing 6205', 'Spares', 'Nos', 210], ['Lubricant Oil SAE 40', 'Consumables', 'Ltr', 285], ['Stainless Bolt M10', 'Spares', 'Nos', 12], ['Copper Wire 2.5mm', 'Raw Material', 'Mtr', 62], ['LED Panel 18W', 'Finished Goods', 'Nos', 340], ['Aluminium Profile', 'Finished Goods', 'Mtr', 190], ['PVC Resin', 'Raw Material', 'Kg', 98], ['Safety Gloves', 'Consumables', 'Box', 520], ['Printed Label Roll', 'Packaging', 'Nos', 75], ['Pallet Wrap Film', 'Packaging', 'Nos', 410]]
    return items.map(([name, category, unit, cost], i) => {
      const lv = r.int(20, 120)
      const stock = i === 8 ? 0 : i % 5 === 2 ? r.int(2, lv) : r.int(lv + 15, lv * 5)
      return { name, category, unit, location: ['Mumbai WH', 'Delhi WH', 'Pune Plant'][i % 3], stock, reorderLevel: lv, cost, price: Math.round(cost * 1.3) }
    })
  },
}

const GST = ['5%', '12%', '18%', '28%']
export const invoices: Entity = {
  key: 'invoices', label: 'Invoice', plural: 'Invoices', icon: 'receipt', description: 'GST invoices with automatic totals, balances and ageing.', printable: true,
  titleField: 'number', subtitleField: 'customer', autoCode: { field: 'number', prefix: 'INV-', pad: 4 }, defaultSort: { key: 'date', dir: 'desc' },
  actions: [{ label: 'Record payment', icon: 'cash', tone: 'green', toast: 'Payment recorded & receipt created', when: (r) => r.balance > 0,
    run: (r, ctx) => ctx.save('payments', { invoice: r.id, date: todayISO(), amount: r.balance, mode: 'UPI', reference: `UTR${Math.floor(1e8 + Math.random() * 9e8)}` }),
    patch: (r) => ({ paid: r.total, collectDays: Math.max(1, daysBetween(r.date, todayISO())) }) }],
  fields: [
    f.code('number', 'Invoice #'), f.ref('customer', 'Customer', 'customers', { required: true }), f.date('date', 'Invoice date', { required: true }), f.date('dueDate', 'Due date', { required: true }),
    f.money('amount', 'Taxable value', { required: true }), f.sel('gstRate', 'GST %', GST, { hideInTable: true, required: true }),
    f.calc('gst', 'GST', 'money', { hideInTable: true }), f.calc('total', 'Total', 'money'), f.money('paid', 'Received', { hint: 'Amount received so far' }), f.calc('balance', 'Balance', 'money'),
    f.calc('status', 'Status', 'select', { options: ['Sent', 'Partial', 'Overdue', 'Paid'], tabs: true }),
    f.calc('ageBucket', 'Ageing', 'select', { options: ['Current', '1-30', '31-60', '61-90', '90+', 'Paid'], hideInTable: true }), f.hidden('collectDays', 'Days to collect'),
  ],
  compute: (v) => {
    const amount = +v.amount || 0, gst = Math.round((amount * (parseFloat(v.gstRate) || 0)) / 100), total = amount + gst, paid = Math.min(+v.paid || 0, total), balance = total - paid
    const od = balance > 0 && v.dueDate ? daysBetween(v.dueDate, todayISO()) : 0
    return { gst, total, paid, balance, status: balance <= 0 ? 'Paid' : od > 0 ? 'Overdue' : paid > 0 ? 'Partial' : 'Sent', ageBucket: balance <= 0 ? 'Paid' : od <= 0 ? 'Current' : od <= 30 ? '1-30' : od <= 60 ? '31-60' : od <= 90 ? '61-90' : '90+' }
  },
  stats: [
    { label: 'Invoices', agg: 'count' }, { label: 'Billed (incl. GST)', agg: 'sum', field: 'total', format: 'money' },
    { label: 'Outstanding', agg: 'sum', field: 'balance', format: 'money' }, { label: 'Overdue', agg: 'count', where: (r) => r.status === 'Overdue' },
  ],
  seed: (r) => A(N.invoices).map((i) => {
    const date = r.day(-Math.round(5 + ((N.invoices - 1 - i) / N.invoices) * 175 + r.int(0, 3)))
    const terms = r.pick([15, 30, 30, 45]); const d = new Date(date + 'T12:00:00'); d.setDate(d.getDate() + terms)
    const amount = r.money(15000, 420000, 500), rate = r.pick(GST), total = amount + Math.round((amount * parseFloat(rate)) / 100)
    const roll = r.next(); const paid = roll < 0.6 ? total : roll < 0.75 ? Math.round((total * r.int(30, 70)) / 100 / 100) * 100 : 0
    return { customer: id('customers', N.customers, r), date, dueDate: d.toISOString().slice(0, 10), amount, gstRate: rate, paid, collectDays: paid === total ? r.int(9, 58) : undefined }
  }),
}

export const SHARED = { employees, customers, vendors, products, invoices }

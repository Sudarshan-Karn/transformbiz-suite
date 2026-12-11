// Files a business hands to the GST portal, Tally or the EPFO, built from one month of a register.
// Nothing here is sent anywhere: each builder returns text that the page downloads.
import type { ExportDef, Line, Row } from '@tb/core'
import { getRows, SELLER } from '@tb/core'

const STATES: Record<string, string> = { '03': 'Punjab', '07': 'Delhi', '08': 'Rajasthan', '19': 'West Bengal', '24': 'Gujarat', '27': 'Maharashtra', '29': 'Karnataka', '33': 'Tamil Nadu', '36': 'Telangana' }
const UQC: Record<string, string> = { Kg: 'KGS', Nos: 'NOS', Ltr: 'LTR', Mtr: 'MTR', Box: 'BOX' }
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

const r2 = (n: number) => Math.round(n * 100) / 100
const amt = (n: number) => r2(n).toFixed(2)
const csv = (rows: (string | number)[][]) => rows.map((r) => r.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\n')
const xml = (s: string) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
/** '2026-11-27' -> '27-Nov-2026', the date style the GST offline tool reads */
const gstDate = (d: string) => `${d.slice(8, 10)}-${MON[+d.slice(5, 7) - 1]}-${d.slice(0, 4)}`
const tag = (m: string) => `${MON[+m.slice(5, 7) - 1]}_${m.slice(0, 4)}`

function buyer(inv: Row) {
  const c = getRows('customers').find((x) => x.id === inv.customer)
  const gstin = String(c?.gstin ?? ''), code = /^\d{2}/.test(gstin) ? gstin.slice(0, 2) : SELLER.state
  return { name: String(c?.name ?? inv.customer ?? ''), gstin, code, inter: code !== SELLER.state }
}
/** Taxable value and tax for each line, split as CGST+SGST or IGST the same way the invoice does. */
function lineTax(l: Line, inter: boolean) {
  const taxable = (+l.qty || 0) * (+l.rate || 0), tax = (taxable * (+l.gstRate || 0)) / 100
  return { taxable, igst: inter ? tax : 0, cgst: inter ? 0 : tax / 2, sgst: inter ? 0 : tax / 2 }
}
const invMonth = (r: Row) => (r.date ? String(r.date).slice(0, 7) : undefined)
const byDate = (a: Row, b: Row) => String(a.date).localeCompare(String(b.date)) || String(a.number).localeCompare(String(b.number))

/** GSTR-1 table 4A (B2B): one row per invoice and tax rate, in the GST offline tool's column order. */
export const gstr1B2B: ExportDef = {
  label: 'GSTR-1: B2B invoices (CSV)',
  hint: 'One row per invoice and GST rate, in the column order of the GST offline tool’s b2b sheet. Paste it into the tool, check the totals against your books, then file the return yourself on the GST portal.',
  month: invMonth,
  build: (rows, m) => {
    const out: (string | number)[][] = [['GSTIN/UIN of Recipient', 'Receiver Name', 'Invoice Number', 'Invoice date', 'Invoice Value', 'Place Of Supply', 'Reverse Charge', 'Applicable % of Tax Rate', 'Invoice Type', 'E-Commerce GSTIN', 'Rate', 'Taxable Value', 'Cess Amount']]
    for (const inv of [...rows].sort(byDate)) {
      const b = buyer(inv), byRate = new Map<number, number>()
      for (const l of (inv.lines ?? []) as Line[]) byRate.set(+l.gstRate || 0, (byRate.get(+l.gstRate || 0) ?? 0) + lineTax(l, b.inter).taxable)
      for (const [rate, taxable] of [...byRate].sort((a, z) => a[0] - z[0]))
        out.push([b.gstin, b.name, inv.number, gstDate(inv.date), amt(inv.total), `${b.code}-${STATES[b.code] ?? ''}`, 'N', '', 'Regular B2B', '', rate, amt(taxable), '0.00'])
    }
    return { name: `GSTR1_B2B_${tag(m)}.csv`, text: csv(out) }
  },
}

/** GSTR-1 table 12 (HSN-wise summary of B2B supplies). */
export const gstr1HSN: ExportDef = {
  label: 'GSTR-1: HSN summary (CSV)',
  hint: 'HSN-wise totals of the month’s B2B invoices, in the column order of the GST offline tool’s HSN (B2B) sheet. Check that each HSN code and unit is right for your items before you file.',
  month: invMonth,
  build: (rows, m) => {
    const g = new Map<string, { hsn: string; item: string; uqc: string; rate: number; qty: number; taxable: number; igst: number; cgst: number; sgst: number }>()
    for (const inv of rows) {
      const { inter } = buyer(inv)
      for (const l of (inv.lines ?? []) as Line[]) {
        const k = `${l.hsn}|${l.gstRate}|${l.unit ?? ''}`, t = lineTax(l, inter)
        const x = g.get(k) ?? { hsn: String(l.hsn ?? ''), item: l.item, uqc: UQC[l.unit ?? ''] ?? 'OTH', rate: +l.gstRate || 0, qty: 0, taxable: 0, igst: 0, cgst: 0, sgst: 0 }
        x.qty += +l.qty || 0; x.taxable += t.taxable; x.igst += t.igst; x.cgst += t.cgst; x.sgst += t.sgst; g.set(k, x)
      }
    }
    const out: (string | number)[][] = [['HSN', 'Description', 'UQC', 'Total Quantity', 'Total Value', 'Rate', 'Taxable Value', 'Integrated Tax Amount', 'Central Tax Amount', 'State/UT Tax Amount', 'Cess Amount']]
    for (const x of [...g.values()].sort((a, z) => a.hsn.localeCompare(z.hsn) || a.rate - z.rate))
      out.push([x.hsn, x.item, x.uqc, x.qty, amt(x.taxable + x.igst + x.cgst + x.sgst), x.rate, amt(x.taxable), amt(x.igst), amt(x.cgst), amt(x.sgst), '0.00'])
    return { name: `GSTR1_HSN_${tag(m)}.csv`, text: csv(out) }
  },
}

/** Sales vouchers in Tally's XML import format (Gateway of Tally > Import > Transactions). */
export const tallySales: ExportDef = {
  label: 'Tally: sales vouchers (XML)',
  hint: 'Import it in Tally from Gateway of Tally > Import > Transactions. Each customer needs a ledger with the same name, and the sales and tax ledgers are called Sales, Output CGST, Output SGST and Output IGST. Rename them in the file or in Tally if yours differ, and try it on a copy of your company first.',
  month: invMonth,
  build: (rows, m) => {
    const entry = (ledger: string, debit: boolean, value: number) => value ? `<ALLLEDGERENTRIES.LIST><LEDGERNAME>${xml(ledger)}</LEDGERNAME><ISDEEMEDPOSITIVE>${debit ? 'Yes' : 'No'}</ISDEEMEDPOSITIVE><AMOUNT>${debit ? '-' : ''}${amt(value)}</AMOUNT></ALLLEDGERENTRIES.LIST>` : ''
    const vouchers = [...rows].sort(byDate).map((inv) => {
      const b = buyer(inv), items = ((inv.lines ?? []) as Line[]).map((l) => `${l.item} x ${l.qty}`).join(', ')
      return `<TALLYMESSAGE xmlns:UDF="TallyUDF"><VOUCHER VCHTYPE="Sales" ACTION="Create" OBJVIEW="Accounting Voucher View">`
        + `<DATE>${String(inv.date).replace(/-/g, '')}</DATE><VOUCHERTYPENAME>Sales</VOUCHERTYPENAME><VOUCHERNUMBER>${xml(inv.number)}</VOUCHERNUMBER>`
        + `<PARTYLEDGERNAME>${xml(b.name)}</PARTYLEDGERNAME><PARTYGSTIN>${xml(b.gstin)}</PARTYGSTIN><NARRATION>${xml(items)}</NARRATION><PERSISTEDVIEW>Accounting Voucher View</PERSISTEDVIEW>`
        + entry(b.name, true, +inv.total || 0) + entry('Sales', false, +inv.amount || 0) + entry('Output CGST', false, +inv.cgst || 0) + entry('Output SGST', false, +inv.sgst || 0) + entry('Output IGST', false, +inv.igst || 0)
        + `</VOUCHER></TALLYMESSAGE>`
    })
    const text = `<ENVELOPE><HEADER><TALLYREQUEST>Import Data</TALLYREQUEST></HEADER><BODY><IMPORTDATA><REQUESTDESC><REPORTNAME>Vouchers</REPORTNAME></REQUESTDESC><REQUESTDATA>\n${vouchers.join('\n')}\n</REQUESTDATA></IMPORTDATA></BODY></ENVELOPE>\n`
    return { name: `Tally_Sales_${tag(m)}.xml`, text, type: 'application/xml' }
  },
}

/** EPFO ECR 2.0 text file: one line per member, fields joined by #~#. */
export const pfEcr: ExportDef = {
  label: 'PF ECR file (TXT)',
  hint: 'The monthly return for the EPFO unified portal: one line per employee with UAN, wages and the EPF and EPS split, capped at ₹15,000 of basic. Unpaid days come from attendance and go in as NCP days.',
  month: (r) => (r.payDate ? String(r.payDate).slice(0, 7) : undefined),
  build: (rows, m) => {
    const emps = getRows('employees')
    const lines = rows.filter((p) => (+p.pf || 0) > 0).map((p) => {
      const lop = +p.lopDays || 0, e = emps.find((x) => x.id === p.employee), wage = Math.min(Math.round((+p.basic || 0) * (30 - lop) / 30), 15000), eps = Math.round(wage * 0.0833), epf = +p.pf || 0
      return [e?.uan ?? '', String(e?.name ?? p.employee).toUpperCase(), Math.round(+p.gross || 0), wage, wage, wage, epf, eps, epf - eps, Math.round(lop), 0].join('#~#')
    })
    return { name: `ECR_${tag(m)}.txt`, text: lines.join('\n') + '\n', type: 'text/plain' }
  },
}

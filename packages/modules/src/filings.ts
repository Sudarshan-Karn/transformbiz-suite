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

/* ---------------- e-invoice (IRP) and e-way bill (NIC) JSON ---------------- */

/** Central PIN code of each sample city; real customers carry their own address and PIN. */
const PIN: Record<string, number> = { Mumbai: 400001, Delhi: 110001, Bengaluru: 560001, Chennai: 600001, Pune: 411001, Ahmedabad: 380001, Surat: 395003, Jaipur: 302001, Kolkata: 700001, Hyderabad: 500001, Ludhiana: 141001, Coimbatore: 641001 }
/** '2026-11-27' -> '27/11/2026', the date style the IRP and e-way bill portal read */
const slashDate = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`
const sellerAddr = () => { const m = SELLER.address.match(/^(.*),\s*([A-Za-z ]+)\s+(\d{6})$/); return { addr: m?.[1] ?? SELLER.address, place: m?.[2] ?? 'Mumbai', pin: +(m?.[3] ?? 400001) } }
function party(inv: Row) {
  const c = getRows('customers').find((x) => x.id === inv.customer)
  const b = buyer(inv), city = String(c?.city ?? '')
  return { ...b, addr: String(c?.address || city || 'Address'), place: city || 'City', pin: +(c?.pincode || PIN[city] || 0) }
}
const b2b = (rows: Row[]) => [...rows].filter((r) => /^\d{2}[A-Z0-9]{13}$/.test(buyer(r).gstin)).sort(byDate)

/** IRP e-invoice JSON (schema 1.1): a list of invoices to upload in the e-invoice portal's bulk tool or send through a GSP. */
export const eInvoiceJson: ExportDef = {
  label: 'e-Invoice: IRP JSON (schema 1.1)',
  hint: 'One e-invoice per B2B invoice in the month, in the IRP’s JSON format. Upload it on the e-invoice portal (or through your GSP) to get each IRN and signed QR, then add the IRN to the invoice. Buyer address and PIN are taken from the customer record; check them first.',
  month: invMonth,
  build: (rows, m) => {
    const s = sellerAddr()
    const list = b2b(rows).map((inv) => {
      const p = party(inv)
      const items = ((inv.lines ?? []) as Line[]).map((l, i) => {
        const t = lineTax(l, p.inter)
        return { SlNo: String(i + 1), PrdDesc: l.item, IsServc: 'N', HsnCd: String(l.hsn ?? ''), Qty: +l.qty || 0, Unit: UQC[l.unit ?? ''] ?? 'OTH', UnitPrice: r2(+l.rate || 0), TotAmt: r2(t.taxable), AssAmt: r2(t.taxable), GstRt: +l.gstRate || 0, IgstAmt: r2(t.igst), CgstAmt: r2(t.cgst), SgstAmt: r2(t.sgst), TotItemVal: r2(t.taxable + t.igst + t.cgst + t.sgst) }
      })
      const sum = (k: 'AssAmt' | 'CgstAmt' | 'SgstAmt' | 'IgstAmt' | 'TotItemVal') => r2(items.reduce((a, x) => a + x[k], 0))
      return {
        Version: '1.1',
        TranDtls: { TaxSch: 'GST', SupTyp: 'B2B', RegRev: 'N', IgstOnIntra: 'N' },
        DocDtls: { Typ: 'INV', No: String(inv.number).slice(0, 16), Dt: slashDate(inv.date) },
        SellerDtls: { Gstin: SELLER.gstin, LglNm: SELLER.name, Addr1: s.addr, Loc: s.place, Pin: s.pin, Stcd: SELLER.state },
        BuyerDtls: { Gstin: p.gstin, LglNm: p.name, Pos: p.code, Addr1: p.addr, Loc: p.place, Pin: p.pin, Stcd: p.code },
        ItemList: items,
        ValDtls: { AssVal: sum('AssAmt'), CgstVal: sum('CgstAmt'), SgstVal: sum('SgstAmt'), IgstVal: sum('IgstAmt'), TotInvVal: sum('TotItemVal') },
      }
    })
    return { name: `eInvoice_${tag(m)}.json`, text: JSON.stringify(list, null, 2), type: 'application/json' }
  },
}

/** NIC e-way bill bulk JSON for invoices over ₹50,000 (goods moving by road). */
export const eWayBillJson: ExportDef = {
  label: 'e-Way bills: bulk JSON (over ₹50,000)',
  hint: 'Part A for every invoice over ₹50,000 in the month, in the e-way bill portal’s bulk upload format, by road with distance worked out from the PIN codes. Add the vehicle number (Part B) on the portal or in the file before the goods move.',
  month: invMonth,
  build: (rows, m) => {
    const s = sellerAddr()
    const billLists = [...rows].filter((r) => (+r.total || 0) > 50000).sort(byDate).map((inv) => {
      const p = party(inv), lines = (inv.lines ?? []) as Line[]
      const t = lines.map((l) => lineTax(l, p.inter)), sum = (k: 'taxable' | 'igst' | 'cgst' | 'sgst') => r2(t.reduce((a, x) => a + x[k], 0))
      return {
        userGstin: SELLER.gstin, supplyType: 'O', subSupplyType: 1, subSupplyDesc: '', docType: 'INV', docNo: String(inv.number), docDate: slashDate(inv.date),
        fromGstin: SELLER.gstin, fromTrdName: SELLER.name, fromAddr1: s.addr, fromAddr2: '', fromPlace: s.place, fromPincode: s.pin, fromStateCode: +SELLER.state, actFromStateCode: +SELLER.state,
        toGstin: p.gstin || 'URP', toTrdName: p.name, toAddr1: p.addr, toAddr2: '', toPlace: p.place, toPincode: p.pin, toStateCode: +p.code, actToStateCode: +p.code,
        transactionType: 1, totalValue: sum('taxable'), cgstValue: sum('cgst'), sgstValue: sum('sgst'), igstValue: sum('igst'), cessValue: 0, cessNonAdvolValue: 0, otherValue: 0,
        totInvValue: r2(sum('taxable') + sum('cgst') + sum('sgst') + sum('igst')),
        transMode: 1, transDistance: 0, transporterId: '', transporterName: '', transDocNo: '', transDocDate: '', vehicleNo: '', vehicleType: 'R',
        itemList: lines.map((l, i) => ({ itemNo: i + 1, productName: l.item, productDesc: l.item, hsnCode: +String(l.hsn ?? '').replace(/\D/g, '') || 0, quantity: +l.qty || 0, qtyUnit: UQC[l.unit ?? ''] ?? 'OTH', taxableAmount: r2(t[i].taxable), sgstRate: p.inter ? 0 : (+l.gstRate || 0) / 2, cgstRate: p.inter ? 0 : (+l.gstRate || 0) / 2, igstRate: p.inter ? +l.gstRate || 0 : 0, cessRate: 0, cessNonAdvol: 0 })),
      }
    })
    return { name: `EWayBills_${tag(m)}.json`, text: JSON.stringify({ version: '1.0.0621', billLists }, null, 2), type: 'application/json' }
  },
}

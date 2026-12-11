// Bank statement import: reads the CSV that Indian banks let you download (HDFC, ICICI, SBI, Axis,
// Kotak and similar layouts), keeps the credits, and matches each one to an open invoice.
import type { Importer, Row } from '@tb/core'
import { getRows, money } from '@tb/core'

const MON: Record<string, string> = { jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06', jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12' }

/** Split one CSV line, honouring quotes. */
function cells(line: string, sep = ',') {
  const out: string[] = []; let cur = '', q = false
  for (let i = 0; i < line.length; i++) {
    const c = line[i]
    if (q) { if (c === '"' && line[i + 1] === '"') { cur += '"'; i++ } else if (c === '"') q = false; else cur += c }
    else if (c === '"') q = true
    else if (c === sep) { out.push(cur.trim()); cur = '' }
    else cur += c
  }
  out.push(cur.trim()); return out
}
/** 27/11/2026, 27-11-26, 27 Nov 2026, 27-Nov-2026 or 2026-11-27 -> 2026-11-27 */
export function isoDate(s: string): string | null {
  const t = s.trim()
  let m = t.match(/^(\d{4})-(\d{2})-(\d{2})/); if (m) return `${m[1]}-${m[2]}-${m[3]}`
  m = t.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/)
  if (m) { const y = m[3].length === 2 ? `20${m[3]}` : m[3]; return `${y}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` }
  m = t.match(/^(\d{1,2})[\s/-]([A-Za-z]{3})[A-Za-z]*[\s/-](\d{2,4})$/)
  if (m && MON[m[2].toLowerCase()]) { const y = m[3].length === 2 ? `20${m[3]}` : m[3]; return `${y}-${MON[m[2].toLowerCase()]}-${m[1].padStart(2, '0')}` }
  return null
}
const amount = (s: string) => { const v = parseFloat(String(s ?? '').replace(/[₹,\s]|INR|Cr\.?$/gi, '')); return isFinite(v) ? v : 0 }
const find = (h: string[], re: RegExp) => h.findIndex((x) => re.test(x))

/** Find the invoice a credit pays: by invoice number in the narration, then by an exact open balance. */
export function matchCredit(narration: string, amt: number): { invoice?: string; status: 'Matched' | 'Review' | 'Unmatched'; why: string } {
  const open = getRows('invoices').filter((i) => (+i.balance || 0) > 0)
  const text = narration.toUpperCase().replace(/\s+/g, '')
  for (const inv of open) {
    const num = String(inv.number ?? '').toUpperCase(), digits = num.replace(/\D/g, '')
    if (num && (text.includes(num) || text.includes(num.replace(/-/g, '')) || (digits.length >= 3 && new RegExp(`INV\\D?0*${+digits}(\\D|$)`).test(text))))
      return Math.abs(amt - inv.balance) < 1 || amt < inv.balance ? { invoice: inv.id, status: 'Matched', why: `${num} named in the narration` } : { invoice: inv.id, status: 'Review', why: `${num} named, but ${money(amt)} is more than its ${money(inv.balance)} balance` }
  }
  const same = open.filter((i) => Math.abs((+i.balance || 0) - amt) < 1)
  if (same.length === 1) return { invoice: same[0].id, status: 'Review', why: `amount equals the balance of ${same[0].number}` }
  const customers = getRows('customers')
  const byName = same.filter((i) => { const c = customers.find((x) => x.id === i.customer); const w = String(c?.name ?? '').split(' ')[0]?.toUpperCase(); return w && w.length > 2 && text.includes(w) })
  if (byName.length === 1) return { invoice: byName[0].id, status: 'Review', why: `customer name and amount match ${byName[0].number}` }
  return { status: 'Unmatched', why: 'no invoice number or matching balance' }
}

/** Importer for the Bank Reconciliation register: credits only, matched to invoices, duplicates skipped. */
export const bankStatementCsv: Importer = {
  label: 'Import bank statement',
  accept: '.csv,text/csv,.txt',
  hint: 'Download the statement from your net banking as CSV (Excel files: save as CSV first). Only money received is imported; payments you made are skipped. Nothing is recorded against an invoice until you confirm the match.',
  parse: (text) => {
    const lines = text.replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.trim())
    const hi = lines.findIndex((l) => /date/i.test(l) && /(narration|description|particulars|remarks|details)/i.test(l))
    if (hi < 0) return { rows: [], error: 'Could not find the header row. The file needs Date, Narration (or Description) and Credit (or Deposit) columns.' }
    const sep = lines[hi].includes('\t') ? '\t' : (lines[hi].split(';').length > lines[hi].split(',').length ? ';' : ',')
    const h = cells(lines[hi], sep).map((x) => x.toLowerCase())
    const iDate = find(h, /^(txn |transaction |value )?date|^date/), iDesc = find(h, /narration|description|particulars|remarks|details/)
    const iCr = find(h, /deposit|credit|^cr\b|cr amount/), iDr = find(h, /withdraw|debit|^dr\b|dr amount/), iAmt = find(h, /^amount/), iType = find(h, /^(cr\/dr|dr\/cr|type)$/)
    if (iDate < 0 || iDesc < 0 || (iCr < 0 && iAmt < 0)) return { rows: [], error: 'Could not find the Date, Narration and Credit columns in this file.' }
    const have = new Set(getRows('bankTxns').map((r) => `${r.date}|${Math.round(+r.amount)}|${String(r.description).slice(0, 40)}`))
    const rows: Partial<Row>[] = []; let debits = 0, dupes = 0, bad = 0
    for (const l of lines.slice(hi + 1)) {
      const c = cells(l, sep), date = isoDate(c[iDate] ?? '')
      if (!date) { bad++; continue }
      let cr = iCr >= 0 ? amount(c[iCr]) : 0
      if (iCr < 0 && iAmt >= 0) { const a = amount(c[iAmt]); cr = iType >= 0 ? (/^c/i.test(c[iType] ?? '') ? a : 0) : a > 0 ? a : 0 }
      if (!(cr > 0)) { if (iDr >= 0 && amount(c[iDr]) > 0) debits++; continue }
      const description = c[iDesc] || 'Credit'
      const k = `${date}|${Math.round(cr)}|${description.slice(0, 40)}`
      if (have.has(k)) { dupes++; continue }
      have.add(k)
      const m = matchCredit(description, cr)
      rows.push({ date, description, amount: cr, matchedInvoice: m.invoice ?? '', status: m.status })
    }
    const n = (s: string) => rows.filter((r) => r.status === s).length
    const note = rows.length
      ? `${n('Matched')} matched to an invoice, ${n('Review')} to check, ${n('Unmatched')} not matched.${debits ? ` ${debits} payment${debits === 1 ? '' : 's'} out skipped.` : ''}${dupes ? ` ${dupes} already imported, skipped.` : ''}${bad ? ` ${bad} lines without a date skipped.` : ''}`
      : `No new credits found.${dupes ? ` ${dupes} already imported.` : ''}${debits ? ` ${debits} payment${debits === 1 ? '' : 's'} out skipped.` : ''}`
    return { rows, note }
  },
}

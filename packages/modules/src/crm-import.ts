import type { Importer, Row } from '@tb/core'
import { getRows } from '@tb/core'

/** Splits CSV or tab-separated text into rows of cells, honouring quotes. */
function table(text: string): string[][] {
  const lines = text.replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.trim())
  if (!lines.length) return []
  const sep = (lines[0].match(/\t/g)?.length ?? 0) > (lines[0].match(/,/g)?.length ?? 0) ? '\t' : lines[0].includes(';') && !lines[0].includes(',') ? ';' : ','
  return lines.map((line) => {
    const out: string[] = []; let cur = '', q = false
    for (let i = 0; i < line.length; i++) {
      const ch = line[i]
      if (q) { if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++ } else if (ch === '"') q = false; else cur += ch }
      else if (ch === '"') q = true
      else if (ch === sep) { out.push(cur.trim()); cur = '' }
      else cur += ch
    }
    out.push(cur.trim()); return out
  })
}

// Column names as they appear in exports from Bigin, Zoho CRM, Tally, Vyapar, Google Contacts and plain spreadsheets.
const COLS: Record<string, string[]> = {
  name: ['business name', 'company', 'company name', 'account name', 'account', 'customer', 'customer name', 'party', 'party name', 'organisation', 'organization', 'firm', 'name'],
  contact: ['contact', 'contact person', 'contact name', 'person', 'owner name', 'full name'],
  phone: ['phone', 'mobile', 'mobile number', 'phone number', 'contact number', 'mobile no', 'phone no', 'whatsapp', 'whatsapp number', 'phone 1 - value'],
  email: ['email', 'email address', 'e-mail', 'email id', 'e-mail 1 - value'],
  city: ['city', 'billing city', 'town', 'location', 'district'],
  gstin: ['gstin', 'gst', 'gst number', 'gst no', 'gstin/uin', 'gstin no'],
  type: ['type', 'customer type', 'category', 'segment'],
  creditLimit: ['credit limit', 'credit', 'credit amount'],
  tags: ['tags', 'tag', 'labels', 'label'],
}
const TYPES = ['Retail', 'Wholesale', 'Distributor', 'Export']
const GSTIN = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/
export const norm = (s: unknown) => String(s ?? '').toLowerCase().replace(/\b(pvt|private|ltd|limited|llp|co|company|the)\b\.?/g, '').replace(/[^a-z0-9]/g, '')
export const tenDigits = (s: unknown) => String(s ?? '').replace(/\D/g, '').slice(-10)

/** Brings customers in from another CRM or a spreadsheet, and leaves out anyone already on the list. */
export const customerImporter: Importer = {
  label: 'Import customers',
  accept: '.csv,.tsv,.txt,text/csv,text/plain',
  hint: 'Works with exports from Bigin, Zoho CRM, Tally, Vyapar or Google Contacts, or any sheet with a header row. From Excel, use File > Save As > CSV first. A customer already on your list (same GSTIN, phone number or business name) is left out, so importing the same file twice adds nobody twice.',
  parse: (text) => {
    const t = table(text)
    if (t.length < 2) return { rows: [], error: 'The file needs a header row and at least one customer under it.' }
    const head = t[0].map((h) => h.toLowerCase().replace(/[_*]/g, ' ').replace(/\s+/g, ' ').trim())
    const at: Record<string, number> = {}
    for (const [k, names] of Object.entries(COLS)) { const i = names.map((n) => head.indexOf(n)).find((i) => i >= 0); if (i != null) at[k] = i }
    if (at.name == null && at.contact == null) return { rows: [], error: 'No column for the business or customer name was found. Name the column "Business name" or "Customer name" and try again.' }

    const have = getRows('customers')
    const seenG = new Set(have.map((c) => String(c.gstin ?? '').toUpperCase()).filter(Boolean))
    const seenP = new Set(have.map((c) => tenDigits(c.phone)).filter((p) => p.length === 10))
    const seenN = new Set(have.map((c) => norm(c.name)).filter(Boolean))
    const rows: Partial<Row>[] = [], dupes: string[] = []
    let blank = 0, badGst = 0, noCity = 0

    for (const cells of t.slice(1)) {
      const get = (k: string) => (at[k] != null ? cells[at[k]] ?? '' : '').trim()
      const name = get('name') || get('contact')
      if (!name) { blank++; continue }
      const gst = get('gstin').toUpperCase().replace(/\s/g, ''), ph = tenDigits(get('phone')), key = norm(name)
      if ((gst && seenG.has(gst)) || (ph.length === 10 && seenP.has(ph)) || (key && seenN.has(key))) { dupes.push(name); continue }
      if (gst) seenG.add(gst); if (ph.length === 10) seenP.add(ph); if (key) seenN.add(key)
      if (gst && !GSTIN.test(gst)) badGst++
      const city = get('city'); if (!city) noCity++
      const type = TYPES.find((x) => x.toLowerCase() === get('type').toLowerCase())
      const credit = Math.round(+get('creditLimit').replace(/[^\d.]/g, ''))
      rows.push({
        name, contact: get('name') ? get('contact') || undefined : undefined, phone: get('phone') || undefined, email: get('email') || undefined,
        city: city || undefined, gstin: gst || undefined, type, creditLimit: credit > 0 ? credit : undefined, tags: get('tags').replace(/;/g, ',') || undefined, status: 'Active',
      })
    }

    const notes = [
      dupes.length ? `${dupes.length} already on your list or repeated in the file, left out: ${dupes.slice(0, 4).join(', ')}${dupes.length > 4 ? ` and ${dupes.length - 4} more` : ''}.` : '',
      blank ? `${blank} row${blank === 1 ? ' has' : 's have'} no name and ${blank === 1 ? 'is' : 'are'} skipped.` : '',
      badGst ? `${badGst} GSTIN${badGst === 1 ? ' looks' : 's look'} wrong; check ${badGst === 1 ? 'it' : 'them'} on the customer page after import.` : '',
      noCity ? `${noCity} ${noCity === 1 ? 'has' : 'have'} no city yet.` : '',
      `Columns found: ${Object.keys(at).map((k) => t[0][at[k]]).join(', ')}.`,
    ].filter(Boolean).join(' ')
    if (!rows.length) return { rows, note: notes, error: dupes.length ? 'Everyone in this file is already on your customer list.' : 'No customers found in this file.' }
    return { rows, note: notes }
  },
}

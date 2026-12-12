// Bring deals in from a spreadsheet or a lead-site export (IndiaMART, TradeIndia, JustDial or any CSV).
// Each row becomes an open deal in the first pipeline, shared fairly between salespeople, and the
// stage automation books its first call. Rows already on the list are left out.
import { getRows, refLabel } from '@tb/core'
import type { Importer, Row } from '@tb/core'
import { isoDate } from './bank'
import { SALES_REPS, isOpen, addDays, defaultPipelineId, pipeStages } from './sales-playbook'

/** Rows of a CSV, TSV or semicolon file. The separator is the one the first line uses most, so ₹2,50,000 survives in a semicolon or tab file. */
export function csvRows(text: string): string[][] {
  const firstLine = text.split(/\r?\n/, 1)[0] ?? ''
  const sep = [',', ';', '\t'].map((c) => ({ c, n: firstLine.split(c).length })).sort((x, y) => y.n - x.n)[0].c
  const out: string[][] = []; let row: string[] = [], cell = '', q = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (q) { if (c === '"' && text[i + 1] === '"') { cell += '"'; i++ } else if (c === '"') q = false; else cell += c; continue }
    if (c === '"') q = true
    else if (c === sep) { row.push(cell.trim()); cell = '' }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell.trim()); if (row.some((x) => x)) out.push(row); row = []; cell = '' }
    else cell += c
  }
  row.push(cell.trim()); if (row.some((x) => x)) out.push(row)
  return out
}

const digits10 = (s: unknown) => String(s ?? '').replace(/\D/g, '').slice(-10)
const amount = (s: string) => { const v = parseFloat(String(s ?? '').replace(/[₹,\s]|INR|Rs\.?/gi, '')); return isFinite(v) && v > 0 ? Math.round(v) : 0 }
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

/** Which lead site a file came from, by its column names. */
export function siteOf(head: string[]) {
  const h = head.join(' ')
  if (/sender_|query_|indiamart/.test(h)) return 'IndiaMART'
  if (/tradeindia|inquiry_id|inquiry id/.test(h)) return 'TradeIndia'
  if (/justdial|jd_|lead_id.*area/.test(h)) return 'JustDial'
  return ''
}

export function parseDeals(text: string, today = new Date()): { rows: Partial<Row>[]; note?: string; error?: string } {
  const rows = csvRows(text.replace(/^﻿/, ''))
  if (rows.length < 2) return { rows: [], error: 'The file needs a first row of column names and at least one deal under it.' }
  const head = rows[0].map((h) => h.toLowerCase().trim())
  const col = (re: RegExp, not?: RegExp) => head.findIndex((h) => re.test(h) && !(not && not.test(h)))
  const ci = col(/company|firm|organi[sz]ation|business|account name|deal name/, /contact|person|email|phone|mobile/)
  const ni = col(/sender_?name|contact|person|buyer|customer name|^full name$|^name$|lead name/, /company|product|email|phone|mobile|number|no\.?$/)
  const pi = col(/mobile|phone|contact no|whatsapp|number/, /email/)
  const ei = col(/e-?mail/)
  const vi = col(/value|amount|budget|deal size|price|order value/)
  const si = col(/stage|status/)
  const oi = col(/owner|assigned|salesperson|sales rep|executive/)
  const ri = col(/source|channel/)
  const di = col(/close|expected/)
  const need = [col(/product|requirement|item/, /value|amount/), col(/message|enquiry|inquiry|query_message|remark|note|comment|detail/)].filter((x) => x >= 0)
  const city = col(/city|location|area/)
  if (ci < 0 && ni < 0) return { rows: [], error: 'Could not find a Company or Name column. Put those words in the first row.' }
  if (pi < 0 && ei < 0) return { rows: [], error: 'Could not find a Mobile, Phone or Email column, so there is no way to reach these leads.' }

  const site = siteOf(head)
  const pipe = defaultPipelineId(), first = pipeStages(pipe)[0], stages = pipeStages(pipe)
  const emps = getRows('employees')
  const openNow = getRows('leads').filter(isOpen)
  const load = new Map(SALES_REPS.map((o) => [o, openNow.filter((l) => l.owner === o).length]))
  const known = new Set(openNow.flatMap((l) => [digits10(l.phone), String(l.email ?? '').toLowerCase()]).filter((x) => x && x.length >= 6))
  const ownerOf = (s: string) => {
    const t = s.trim().toLowerCase(); if (!t) return ''
    return emps.find((e) => String(e.name ?? '').toLowerCase() === t || String(e.name ?? '').toLowerCase().split(' ')[0] === t)?.id ?? ''
  }
  const close = (() => { const d = new Date(today); d.setDate(d.getDate() + 30); return d.toISOString().slice(0, 10) })()
  const out: Partial<Row>[] = [], dup: string[] = [], skipped: string[] = []
  rows.slice(1).forEach((r, i) => {
    const cell = (k: number) => (k >= 0 ? String(r[k] ?? '').trim() : '')
    const contact = cell(ni), name = cell(ci) || contact, phone = cell(pi), email = cell(ei).toLowerCase()
    const line = i + 2
    if (!name) { skipped.push(`row ${line} has no company or name`); return }
    const p10 = digits10(phone), okPhone = /^[6-9]\d{9}$/.test(p10), okMail = EMAIL_RE.test(email)
    if ((p10.length >= 6 && known.has(p10)) || (okMail && known.has(email))) { dup.push(name); return }
    if (!okPhone && !okMail) { skipped.push(`row ${line} (${name}) has no mobile number or email that works`); return }
    if (okPhone) known.add(p10); if (okMail) known.add(email)
    let owner = ownerOf(cell(oi))
    if (!owner) { owner = [...SALES_REPS].sort((a, b) => (load.get(a) ?? 0) - (load.get(b) ?? 0))[0]; }
    load.set(owner, (load.get(owner) ?? 0) + 1)
    const st = stages.find((s) => s.toLowerCase() === cell(si).toLowerCase()) ?? first
    const d = isoDate(cell(di))
    const notes = [...need.map(cell), cell(city) ? `City: ${cell(city)}` : ''].filter(Boolean).join(' · ')
    out.push({
      name, contact: contact && contact !== name ? contact : undefined, phone: okPhone ? `+91 ${p10.slice(0, 5)} ${p10.slice(5)}` : undefined, email: okMail ? email : undefined,
      pipeline: pipe, stage: st, value: amount(cell(vi)), owner, source: cell(ri) || site || 'Spreadsheet import',
      expectedClose: d && d >= addDays(0) ? d : close, notes: notes || undefined,
    })
  })
  const by = SALES_REPS.map((o) => ({ o, n: out.filter((x) => x.owner === o).length })).filter((x) => x.n)
  const bits = [`${out.length} new deal${out.length === 1 ? '' : 's'}${site ? ` from ${site}` : ''}, at ${first} in ${refLabel('salesPipelines', pipe) || 'the first pipeline'}.`]
  if (by.length) bits.push(`Shared out: ${by.map((x) => `${String(refLabel('employees', x.o)).split(' ')[0]} ${x.n}`).join(', ')}. Each gets a first call booked.`)
  if (dup.length) bits.push(`Left out ${dup.length} already on your open deals or repeated in the file: ${dup.slice(0, 3).join(', ')}${dup.length > 3 ? '…' : ''}.`)
  if (skipped.length) bits.push(`Skipped ${skipped.length}: ${skipped.slice(0, 2).join('; ')}${skipped.length > 2 ? '…' : ''}.`)
  return { rows: out, note: bits.join(' '), error: out.length ? undefined : dup.length ? 'Every lead in this file is already on your open deals.' : 'No deals could be read from this file.' }
}

export const dealsImport: Importer = {
  label: 'Import leads', accept: '.csv,.tsv,.txt,text/csv,text/plain',
  hint: 'Works with IndiaMART, TradeIndia and JustDial lead exports, or any sheet saved as CSV with a Company or Name column and a Mobile or Email column. Value, Stage, Owner, Source, Expected close and Product or Message columns are used when present.',
  parse: (text) => parseDeals(text),
}

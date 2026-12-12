// Store orders for the TransformBiz portal (/store). Vercel serverless function.
//
// POST JSON  { ref, items, buyer, utr, total }  records an order paid by UPI, then emails
//            a setup email to the buyer and an order notice to the owner.
// GET  ?c=&s= shows the owner a "confirm payment" page for one order (link from the notice).
// POST form  { c, s }  from that page sends the buyer a "payment confirmed" email.
//
// A static UPI QR cannot tell us whether money arrived, so every order is
// "payment to be confirmed" until the owner matches the UTR in his UPI app.
//
// Environment variables (Vercel > Project > Settings > Environment Variables). All optional:
// with none set the buyer still sees their order and setup steps on screen, and the page
// offers a prefilled email to the owner instead.
//   RESEND_API_KEY      key from resend.com; turns on sending email
//   STORE_FROM_EMAIL    sender, e.g. "TransformBiz <orders@transformbiz.co.in>" (domain verified in Resend)
//   STORE_OWNER_EMAIL   where order notices go
//   STORE_SECRET        any long random string; signs the confirm-payment links
//   STORE_DELIVERY_NOTE text added to the payment-confirmed email (e.g. how to get the code)
//   STORE_SITE_URL      optional; the site address used in confirm links (defaults to the request's host)
//   ORDER_WEBHOOK_URL   optional; each order is POSTed here as JSON (e.g. a Google Apps Script
//                       web app that appends a row to a Sheet)
//   LICENSE_SERVER_URL  optional; the license key server (services/license-server). With
//   LICENSE_ADMIN_TOKEN  its admin token, confirming a payment issues the buyer's license key
//                       and puts it in the payment-confirmed email. See LICENSING.md.

import { createRequire } from 'node:module'
import { createHmac, timingSafeEqual } from 'node:crypto'

const require = createRequire(import.meta.url)
const pricing = require('../apps/portal/src/pricing.json')
const store = require('../apps/portal/src/store/store.json')

const NAMES = {
  crm: '360° CRM package (CRM, Sales, Inventory, Procurement, Payments, KPI tracker, Payroll)',
  crm360: '360° CRM on its own',
  delegation: 'Delegation System',
  kpi: 'KPI Metrics & Tracker',
  sales: 'Sales Workflow Automation',
  payments: 'Customer Payment Manager',
  inventory: 'Inventory Management System',
  procurement: 'Purchase & Supplier Management',
  payroll: 'HR Payroll Management',
  workflow: 'Custom Workflow Automation',
}

const env = process.env
const PRODUCT_BY_NAME = Object.fromEntries(Object.entries(NAMES).map(([id, n]) => [n, id]))

/** Issues (or, for an order that already has one, finds) the buyer's license key. */
async function issueLicense(d) {
  if (!env.LICENSE_SERVER_URL || !env.LICENSE_ADMIN_TOKEN) return null
  const products = Array.isArray(d.p) && d.p.length ? d.p : String(d.i || '').split(', ').map((n) => PRODUCT_BY_NAME[n]).filter(Boolean)
  try {
    const r = await fetch(`${env.LICENSE_SERVER_URL.replace(/\/$/, '')}/v1/admin/keys`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.LICENSE_ADMIN_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ order_ref: d.r, buyer_name: d.n, buyer_email: d.e, business: d.b || '', products, notes: `UPI ${d.u}, ${inr(d.t)}` }),
    })
    if (!r.ok) { console.error('store-order: license failed', r.status, (await r.text()).slice(0, 200)); return { error: `the key server answered ${r.status}` } }
    const k = await r.json()
    return k.key ? { key: k.key } : { error: 'the key server sent no key' }
  } catch (e) { console.error('store-order: license error', e?.message); return { error: 'the key server could not be reached' } }
}
const BRAND = store.brand || 'TransformBiz'
const inr = (n) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(n)
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
const clean = (s, max = 200) => String(s ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max)

/** The price list, from pricing.json. Same rules as the store page. */
function catalogue() {
  const crm = (pricing.plans || []).find((p) => p.featured)
  const out = {}
  for (const [id, price] of Object.entries(pricing.modulePrices || {})) if (typeof price === 'number') out[id] = { id, name: NAMES[id] || id, price, monthly: null }
  if (crm && typeof crm.setup === 'number') out.crm = { id: 'crm', name: NAMES.crm, price: crm.setup, monthly: crm.monthly ?? null }
  return out
}

/** Server-side totals: never trust the price the browser sends. */
function priceOrder(ids) {
  const cat = catalogue()
  let list = [...new Set((Array.isArray(ids) ? ids : []).map(String))].filter((id) => cat[id])
  // the 360° CRM package covers six modules; Checklist and Delegation are bought on their own
  if (list.includes('crm')) { const pkg = new Set(pricing.package || []); list = list.filter((id) => id === 'crm' || !pkg.has(id)) }
  const items = list.map((id) => cat[id])
  const subtotal = items.reduce((s, x) => s + x.price, 0)
  const gstPercent = Number(store.gstPercent) || 0
  const gst = Math.round((subtotal * gstPercent) / 100)
  return { items, subtotal, gstPercent, gst, total: subtotal + gst }
}

// A light guard against someone using the form to send mail to strangers.
const hits = new Map()
function tooMany(ip) {
  const now = Date.now(), list = (hits.get(ip) || []).filter((t) => now - t < 10 * 60 * 1000)
  list.push(now); hits.set(ip, list)
  return list.length > 5
}

const sign = (data) => createHmac('sha256', env.STORE_SECRET || '').update(data).digest('base64url')
function verify(c, s) {
  if (!env.STORE_SECRET || !c || !s) return null
  const a = Buffer.from(sign(c)), b = Buffer.from(String(s))
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null
  try { return JSON.parse(Buffer.from(c, 'base64url').toString('utf8')) } catch { return null }
}

async function sendMail({ to, subject, html, text, replyTo }) {
  if (!env.RESEND_API_KEY || !env.STORE_FROM_EMAIL || !to) return false
  try {
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: env.STORE_FROM_EMAIL, to: [to], subject, html, text, ...(replyTo ? { reply_to: replyTo } : {}) }),
    })
    if (!r.ok) console.error('store-order: email failed', r.status, (await r.text()).slice(0, 300))
    return r.ok
  } catch (e) { console.error('store-order: email error', e?.message); return false }
}

const wrap = (body) => `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.55;color:#101828;max-width:560px">${body}</div>`
const itemsHtml = (o) => `<table style="border-collapse:collapse;width:100%;margin:8px 0 4px">${o.items.map((x) => `<tr><td style="padding:6px 0;border-bottom:1px solid #e6e9f0">${esc(x.name)}${x.monthly ? `<br><span style="color:#586174;font-size:13px">+ ${inr(x.monthly)} a month, billed separately</span>` : ''}</td><td style="padding:6px 0;border-bottom:1px solid #e6e9f0;text-align:right">${inr(x.price)}</td></tr>`).join('')}${o.gst ? `<tr><td style="padding:6px 0">GST ${o.gstPercent}%</td><td style="padding:6px 0;text-align:right">${inr(o.gst)}</td></tr>` : ''}<tr><td style="padding:8px 0;font-weight:bold">Total paid by UPI</td><td style="padding:8px 0;text-align:right;font-weight:bold">${inr(o.total)}</td></tr></table>`
const itemsText = (o) => o.items.map((x) => `- ${x.name}: ${inr(x.price)}${x.monthly ? ` (+ ${inr(x.monthly)} a month, billed separately)` : ''}`).join('\n') + (o.gst ? `\n- GST ${o.gstPercent}%: ${inr(o.gst)}` : '') + `\nTotal paid by UPI: ${inr(o.total)}`

function buyerEmail(o, b, ref, utr) {
  const first = b.name.split(' ')[0]
  const included = (store.included || []).map((x) => `<li>${esc(x)}</li>`).join('')
  const steps = (store.nextSteps || []).map((x) => `<li>${esc(x)}</li>`).join('')
  return {
    subject: `Your ${BRAND} order ${ref}: what happens next`,
    html: wrap(`<p>Hi ${esc(first)},</p><p>Thank you for your order. We have your payment reference and are confirming the payment now. Your access and setup follow as soon as it is confirmed.</p>
<p style="margin:16px 0 4px"><b>Order ${esc(ref)}</b> · UPI reference ${esc(utr)}</p>${itemsHtml(o)}
<p style="margin:18px 0 4px"><b>What happens next</b></p><ol style="margin:0;padding-left:20px">${steps}</ol>
<p style="margin:18px 0 4px"><b>What you get</b></p><ul style="margin:0;padding-left:20px">${included}</ul>
<p style="margin-top:18px">Just reply to this email if you have any questions${store.support?.whatsappShown ? `, or WhatsApp us on ${esc(store.support.whatsappShown)}` : ''}.</p><p>${esc(store.payeeName)}<br>${esc(BRAND)}</p>`),
    text: `Hi ${first},\n\nThank you for your order. We have your payment reference and are confirming the payment now. Your access and setup follow as soon as it is confirmed.\n\nOrder ${ref} · UPI reference ${utr}\n${itemsText(o)}\n\nWhat happens next\n${(store.nextSteps || []).map((x, i) => `${i + 1}. ${x}`).join('\n')}\n\nWhat you get\n${(store.included || []).map((x) => `- ${x}`).join('\n')}\n\nJust reply to this email if you have any questions${store.support?.whatsappShown ? `, or WhatsApp us on ${store.support.whatsappShown}` : ''}.\n\n${store.payeeName}\n${BRAND}`,
  }
}

function ownerEmail(o, b, ref, utr, confirmUrl, mismatch) {
  const rows = [['Name', b.name], ['Business', b.business], ['Email', b.email], ['Phone', b.phone], ['GSTIN', b.gstin], ['Notes', b.notes]].filter(([, v]) => v)
  return {
    subject: `New order ${ref}: ${inr(o.total)}, check UPI ref ${utr}`,
    html: wrap(`<p><b>New store order ${esc(ref)}</b>, payment to be confirmed.</p>
<p>Look for <b>${inr(o.total)}</b> with UPI reference <b>${esc(utr)}</b> (note mentions ${esc(ref)}) in your UPI app's payment history.</p>
${mismatch ? `<p style="color:#c42b2b">The buyer's page showed ${inr(mismatch)}, which differs from the current price list. Check the amount received.</p>` : ''}
${itemsHtml(o)}<table style="border-collapse:collapse;margin-top:10px">${rows.map(([k, v]) => `<tr><td style="padding:3px 14px 3px 0;color:#586174">${k}</td><td>${esc(v)}</td></tr>`).join('')}</table>
${confirmUrl ? `<p style="margin-top:18px"><a href="${esc(confirmUrl)}" style="background:#4338ca;color:#fff;padding:10px 16px;border-radius:8px;text-decoration:none">Payment received: confirm and email the buyer</a></p>` : '<p style="margin-top:18px">Once it matches, reply to this email to write to the buyer.</p>'}`),
    text: `New store order ${ref}, payment to be confirmed.\nLook for ${inr(o.total)} with UPI reference ${utr} in your UPI app.\n${mismatch ? `The buyer's page showed ${inr(mismatch)}; check the amount received.\n` : ''}\n${itemsText(o)}\n\n${rows.map(([k, v]) => `${k}: ${v}`).join('\n')}\n\n${confirmUrl ? `Confirm and email the buyer: ${confirmUrl}` : 'Reply to this email to write to the buyer.'}`,
  }
}

function page(res, status, title, body) {
  res.statusCode = status
  res.setHeader('Content-Type', 'text/html; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('X-Robots-Tag', 'noindex')
  res.end(`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title></head><body style="background:#f4f6fa;margin:0;padding:40px 16px">${wrap(`<div style="background:#fff;border:1px solid #e6e9f0;border-radius:12px;padding:24px">${body}</div>`)}</body></html>`)
}

function json(res, status, data) {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json')
  res.setHeader('Cache-Control', 'no-store')
  res.end(JSON.stringify(data))
}

function readBody(req) {
  const b = req.body
  if (b && typeof b === 'object') return b
  if (typeof b === 'string') {
    try { return JSON.parse(b) } catch { return Object.fromEntries(new URLSearchParams(b)) }
  }
  return {}
}

export default async function handler(req, res) {
  // This file sits at the repo root, so every Vercel project built from the repo gets it.
  // Only the portal (TB_APP unset or "portal") takes orders.
  if (env.TB_APP && env.TB_APP !== 'portal') return json(res, 404, { ok: false })

  const origin = (env.STORE_SITE_URL || `https://${req.headers.host}`).replace(/\/$/, '')

  // Owner opens the link from the order notice: show a button (a GET never sends mail,
  // so mail scanners that open links can't confirm an order by accident).
  if (req.method === 'GET') {
    const q = new URL(req.url || '/', origin).searchParams
    const c = q.get('c') || '', s = q.get('s') || ''
    const d = verify(c, s)
    if (!d) return page(res, 400, 'Link not valid', '<p>This confirm link is not valid. Reply to the buyer from the order email instead.</p>')
    return page(res, 200, `Confirm ${d.r}`, `<p><b>Order ${esc(d.r)}</b> from ${esc(d.n)} (${esc(d.e)})</p><p>${esc(d.i)}<br>Amount: <b>${inr(d.t)}</b> · UPI reference ${esc(d.u)}</p><p>Only press the button once this payment shows in your UPI app. It emails the buyer that payment is confirmed.</p><form method="post" action="/api/store-order"><input type="hidden" name="c" value="${esc(c)}"><input type="hidden" name="s" value="${esc(s)}"><input type="hidden" name="action" value="confirm"><button style="background:#16803c;color:#fff;border:0;padding:11px 18px;border-radius:8px;font-size:15px;cursor:pointer">Payment received: email the buyer</button></form>`)
  }

  if (req.method !== 'POST') { res.setHeader('Allow', 'GET, POST'); return json(res, 405, { ok: false }) }
  const body = readBody(req)

  if (body.action === 'confirm') {
    const d = verify(body.c, body.s)
    if (!d) return page(res, 400, 'Link not valid', '<p>This confirm link is not valid.</p>')
    const note = clean(env.STORE_DELIVERY_NOTE, 2000)
    const lic = await issueLicense(d)
    const keyHtml = lic?.key ? `<p>Your license key is <b style="font-family:monospace">${esc(lic.key)}</b>. Your app checks it each time it starts. It is tied to the web address you first open the app on, so open it on its real address first. Please keep the app and the key within your business, as the license terms that come with the app explain.</p>` : ''
    const keyText = lic?.key ? `\n\nYour license key is ${lic.key}. Your app checks it each time it starts. It is tied to the web address you first open the app on, so open it on its real address first. Please keep the app and the key within your business, as the license terms that come with the app explain.` : ''
    const keyNote = lic?.key
      ? `<p>License key <b style="font-family:monospace">${esc(lic.key)}</b> issued. Make their zip with:<br><code>node scripts/license/package-for-buyer.mjs --key ${esc(lic.key)}</code></p>`
      : lic?.error ? `<p style="color:#c42b2b">No license key was issued: ${esc(lic.error)}. Issue one on your key server's admin page.</p>` : ''
    const sent = await sendMail({
      to: d.e, replyTo: env.STORE_OWNER_EMAIL,
      subject: `Payment confirmed for your ${BRAND} order ${d.r}`,
      html: wrap(`<p>Hi ${esc(String(d.n).split(' ')[0])},</p><p>We have received your payment of <b>${inr(d.t)}</b> for order ${esc(d.r)} (${esc(d.i)}). Thank you.</p>${keyHtml}${note ? `<p>${esc(note).replace(/\n/g, '<br>')}</p>` : '<p>We will be in touch shortly with your app code, the deployment guide and a time for your setup call.</p>'}<p>Just reply to this email if you have any questions.</p><p>${esc(store.payeeName)}<br>${esc(BRAND)}</p>`),
      text: `Hi ${String(d.n).split(' ')[0]},\n\nWe have received your payment of ${inr(d.t)} for order ${d.r} (${d.i}). Thank you.${keyText}\n\n${note || 'We will be in touch shortly with your app code, the deployment guide and a time for your setup call.'}\n\nJust reply to this email if you have any questions${store.support?.whatsappShown ? `, or WhatsApp us on ${store.support.whatsappShown}` : ''}.\n\n${store.payeeName}\n${BRAND}`,
    })
    return sent
      ? page(res, 200, 'Confirmed', `<p><b>Done.</b> ${esc(d.e)} has been told that payment for ${esc(d.r)} is confirmed.</p>${keyNote}`)
      : page(res, 502, 'Not sent', `<p>The email could not be sent. Check RESEND_API_KEY and STORE_FROM_EMAIL in Vercel, or reply to the buyer from the order email.</p>${keyNote}`)
  }

  // New order
  if (body.website) return json(res, 200, { ok: true }) // honeypot filled in: a bot
  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'unknown'
  if (tooMany(ip)) return json(res, 429, { ok: false, error: 'Too many orders from this connection. Please try again in a few minutes.' })

  const b = body.buyer || {}
  const buyer = { name: clean(b.name, 80), business: clean(b.business, 120), email: clean(b.email, 120).toLowerCase(), phone: clean(b.phone, 20), gstin: clean(b.gstin, 15).toUpperCase(), notes: clean(b.notes, 500) }
  const ref = clean(body.ref, 20), utr = clean(body.utr, 30).replace(/\s/g, '')
  const errors = []
  if (!/^TB-\d{6}-[A-Z0-9]{5}$/.test(ref)) errors.push('order reference')
  if (buyer.name.length < 2) errors.push('name')
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(buyer.email)) errors.push('email')
  if (!/^(\+?91[\s-]?)?[6-9]\d{9}$/.test(buyer.phone.replace(/[\s-]/g, ''))) errors.push('phone')
  if (!/^[A-Za-z0-9]{10,22}$/.test(utr)) errors.push('UPI reference')
  const o = priceOrder(body.items)
  if (!o.items.length) errors.push('items')
  if (errors.length) return json(res, 400, { ok: false, error: `Please check: ${errors.join(', ')}.` })

  const shown = Number(body.total)
  const mismatch = Number.isFinite(shown) && Math.round(shown) !== o.total ? Math.round(shown) : 0
  const configured = !!(env.RESEND_API_KEY && env.STORE_FROM_EMAIL)

  let confirmUrl = ''
  if (env.STORE_SECRET) {
    const c = Buffer.from(JSON.stringify({ r: ref, n: buyer.name, e: buyer.email, b: buyer.business, t: o.total, u: utr, i: o.items.map((x) => x.name).join(', '), p: o.items.map((x) => x.id) })).toString('base64url')
    confirmUrl = `${origin}/api/store-order?c=${c}&s=${sign(c)}`
  }

  const be = buyerEmail(o, buyer, ref, utr)
  const oe = ownerEmail(o, buyer, ref, utr, confirmUrl, mismatch)
  const [toBuyer, toOwner, recorded] = await Promise.all([
    sendMail({ to: buyer.email, replyTo: env.STORE_OWNER_EMAIL, ...be }),
    sendMail({ to: env.STORE_OWNER_EMAIL, replyTo: buyer.email, ...oe }),
    env.ORDER_WEBHOOK_URL
      ? fetch(env.ORDER_WEBHOOK_URL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ref, at: new Date().toISOString(), status: 'payment to be confirmed', utr, total: o.total, subtotal: o.subtotal, gst: o.gst, items: o.items.map((x) => x.name).join(', '), ...buyer }) }).then((r) => r.ok).catch(() => false)
      : Promise.resolve(false),
  ])

  return json(res, 200, { ok: true, ref, total: o.total, status: 'payment_to_be_confirmed', configured, emailed: { buyer: toBuyer, owner: toOwner }, recorded })
}

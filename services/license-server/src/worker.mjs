// TransformBiz license key server. Runs as a Cloudflare Worker (see ../README.md).
//
//   POST /v1/check                 the apps call this on start-up: { key, domain, app, mark, build }
//                                  answers a signed note { p, sig } saying ok or why not
//   GET  /admin                    a small page to see keys, where each copy runs, and switch keys off
//   GET  /v1/admin/keys            every key with where it has run        (Authorization: Bearer ADMIN_TOKEN)
//   POST /v1/admin/keys            issue a key { order_ref, buyer_name, buyer_email, business, products | apps, max_domains, domains, notes }
//   GET  /v1/admin/keys/<key>      one key and its check-ins
//   POST /v1/admin/keys/<key>      change { status: active|revoked, max_domains, domains, apps, notes }
//   GET  /v1/admin/trace?mark=     which buyer a mark found in a leaked copy belongs to
//
// Settings (Worker secrets / vars):
//   SIGNING_KEY          private key as JSON (from scripts/license/make-keys.mjs); the apps hold the public half
//   ADMIN_TOKEN          long random string for the admin API and page
//   DB                   D1 database binding, or SUPABASE_URL + SUPABASE_SERVICE_KEY
//   TOKEN_DAYS           optional, default 7: how long an app keeps working without reaching this server
//   DEFAULT_MAX_DOMAINS  optional, default 2: web addresses a new key may be used on

import { pickStore } from './stores.mjs'
import { ADMIN_PAGE } from './admin-page.mjs'
import { newKey, newMark, isKey, isMark, appsForProducts, appAllowed, normDomain, isDomain, parseBuildVar, ALL_APPS } from './marks.mjs'

const enc = new TextEncoder()
const b64u = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

let signer = null
async function sign(env, payload) {
  if (!signer || signer.src !== env.SIGNING_KEY) {
    const jwk = JSON.parse(env.SIGNING_KEY)
    signer = { src: env.SIGNING_KEY, key: await crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']) }
  }
  const p = b64u(enc.encode(JSON.stringify(payload)))
  const sig = b64u(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, signer.key, enc.encode(p)))
  return { p, sig }
}

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '86400' }
const json = (data, status = 200, extra = {}) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...extra } })
const str = (v, max) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max) : '')

async function sameSecret(a, b) {
  if (!a || !b) return false
  const [x, y] = await Promise.all([a, b].map((s) => crypto.subtle.digest('SHA-256', enc.encode(s))))
  const u = new Uint8Array(x), v = new Uint8Array(y)
  let d = 0
  for (let i = 0; i < u.length; i++) d |= u[i] ^ v[i]
  return d === 0
}

async function check(req, env, store, ctx) {
  let body
  try { body = await req.json() } catch { return json({ error: 'bad request' }, 400, CORS) }
  const key = str(body?.key, 40).toUpperCase()
  const domain = normDomain(str(body?.domain, 253))
  const app = str(body?.app, 40)
  if (!key || !isDomain(domain) || !/^[a-z0-9-]{1,40}$/.test(app)) return json({ error: 'bad request' }, 400, CORS)
  // A browser always sends the page's own address as Origin; it must match the domain claimed.
  const origin = req.headers.get('Origin')
  if (origin) {
    let host = ''
    try { host = normDomain(new URL(origin).hostname) } catch {}
    if (host !== domain) return json({ error: 'origin does not match domain' }, 400, CORS)
  }

  const rec = isKey(key) ? await store.getKey(key) : null
  let s = 'ok', result = 'ok', m
  if (!rec) s = 'invalid'
  else if (rec.status !== 'active') s = 'revoked'
  else if (!appAllowed(rec.apps, app)) s = 'app_not_licensed'
  else if (!rec.domains.includes(domain)) {
    if (rec.domains.length < rec.max_domains) {
      await store.updateKey(key, { domains: [...rec.domains, domain] })
      result = 'activated'
    } else s = 'wrong_domain'
  }
  if (s !== 'ok') result = s

  // A copy whose CSS mark differs from its key's mark was built for someone else: note who.
  const build = str(body?.build, 40)
  const buildMark = parseBuildVar(build)
  const cfgMark = str(body?.mark, 16).toUpperCase()
  if (rec && ((buildMark && buildMark !== rec.mark) || (cfgMark && cfgMark !== rec.mark))) result += ' (mark of another copy)'

  const at = new Date().toISOString()
  const event = store.addEvent({ key: key.slice(0, 40), domain, app, result, build: buildMark || cfgMark || build.slice(0, 16), country: req.cf?.country || req.headers.get('CF-IPCountry') || '', at })
  if (ctx?.waitUntil) ctx.waitUntil(event.catch(() => {})); else await event.catch(() => {})

  const now = Math.floor(Date.now() / 1000)
  const days = Number(env.TOKEN_DAYS) > 0 ? Number(env.TOKEN_DAYS) : 7
  if (s === 'wrong_domain') m = `It is set up for ${rec.domains.join(', ')}.`
  const payload = { v: 1, s, k: key, d: domain, a: app, iat: now, exp: now + (s === 'ok' ? days * 86400 : 3600), ...(m ? { m } : {}) }
  return json(await sign(env, payload), 200, CORS)
}

function summarise(keys, events) {
  const byKey = new Map()
  for (const e of events) {
    const k = byKey.get(e.key) || new Map()
    const id = `${e.domain} ${e.app}`
    const row = k.get(id) || { domain: e.domain, app: e.app, first: e.at, last: e.at, checks: 0, blocked: 0, countries: new Set(), results: new Set() }
    row.checks++
    if (!/^(ok|activated)/.test(e.result)) row.blocked++
    if (e.at < row.first) row.first = e.at
    if (e.at > row.last) row.last = e.at
    if (e.country) row.countries.add(e.country)
    row.results.add(e.result)
    k.set(id, row)
    byKey.set(e.key, k)
  }
  const flat = (k) => [...(byKey.get(k)?.values() || [])].map((r) => ({ ...r, countries: [...r.countries], results: [...r.results] })).sort((a, b) => (a.last < b.last ? 1 : -1))
  const known = new Set(keys.map((k) => k.key))
  return {
    keys: keys.map((k) => ({ ...k, seen: flat(k.key) })),
    unknown: [...byKey.keys()].filter((k) => !known.has(k)).map((k) => ({ key: k, seen: flat(k) })),
  }
}

async function admin(req, env, store, path) {
  if (!env.ADMIN_TOKEN) return json({ error: 'admin is off: set ADMIN_TOKEN' }, 503)
  const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '')
  if (!(await sameSecret(token, env.ADMIN_TOKEN))) return json({ error: 'not allowed' }, 401)
  const url = new URL(req.url)

  if (path === '/v1/admin/keys' && req.method === 'GET') {
    const [keys, events] = await Promise.all([store.listKeys(), store.listEvents(null, 5000)])
    return json(summarise(keys, events))
  }

  if (path === '/v1/admin/keys' && req.method === 'POST') {
    let b
    try { b = await req.json() } catch { return json({ error: 'bad request' }, 400) }
    const order_ref = str(b.order_ref, 40)
    if (order_ref) {
      const existing = await store.findByOrder(order_ref)
      if (existing) return json({ ...existing, existing: true })
    }
    const apps = Array.isArray(b.apps) && b.apps.length ? b.apps.map((a) => str(a, 40)).filter((a) => a === '*' || ALL_APPS.includes(a)) : appsForProducts(b.products)
    if (!apps.length) return json({ error: 'say which apps: products (store ids) or apps (folder names, or "*")' }, 400)
    const domains = (Array.isArray(b.domains) ? b.domains : []).map((d) => normDomain(str(d, 253))).filter(isDomain)
    const max = Number(b.max_domains) > 0 ? Math.min(Number(b.max_domains), 20) : Number(env.DEFAULT_MAX_DOMAINS) > 0 ? Number(env.DEFAULT_MAX_DOMAINS) : 2
    const rec = {
      key: newKey(), mark: newMark(), order_ref, apps, domains, max_domains: Math.max(max, domains.length), status: 'active',
      buyer_name: str(b.buyer_name, 80), buyer_email: str(b.buyer_email, 120), business: str(b.business, 120), notes: str(b.notes, 500),
      created_at: new Date().toISOString(),
    }
    await store.insertKey(rec)
    return json(rec, 201)
  }

  const one = path.match(/^\/v1\/admin\/keys\/(TB-[0-9A-Z-]+)$/)
  if (one) {
    const rec = await store.getKey(one[1])
    if (!rec) return json({ error: 'no such key' }, 404)
    if (req.method === 'GET') return json(summarise([rec], await store.listEvents(rec.key, 2000)).keys[0])
    if (req.method === 'POST' || req.method === 'PATCH') {
      let b
      try { b = await req.json() } catch { return json({ error: 'bad request' }, 400) }
      const patch = {}
      if (b.status === 'active' || b.status === 'revoked') patch.status = b.status
      if (Number(b.max_domains) > 0) patch.max_domains = Math.min(Number(b.max_domains), 20)
      if (Array.isArray(b.domains)) patch.domains = b.domains.map((d) => normDomain(str(d, 253))).filter(isDomain)
      if (Array.isArray(b.apps)) patch.apps = b.apps.map((a) => str(a, 40)).filter((a) => a === '*' || ALL_APPS.includes(a))
      if (typeof b.notes === 'string') patch.notes = str(b.notes, 500)
      await store.updateKey(rec.key, patch)
      return json(await store.getKey(rec.key))
    }
  }

  if (path === '/v1/admin/trace' && req.method === 'GET') {
    const mark = (url.searchParams.get('mark') || '').toUpperCase()
    if (!isMark(mark)) return json({ error: 'a mark is 8 characters' }, 400)
    const rec = await store.findByMark(mark)
    return rec ? json(rec) : json({ error: 'no key has this mark' }, 404)
  }

  return json({ error: 'not found' }, 404)
}

export async function handle(req, env, ctx, store = pickStore(env)) {
  const path = new URL(req.url).pathname.replace(/\/+$/, '') || '/'
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS })
  if (path === '/v1/check' && req.method === 'POST') return check(req, env, store, ctx)
  if (path === '/v1/health') return json({ ok: true })
  if (path === '/admin' && req.method === 'GET') return new Response(ADMIN_PAGE, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex', 'Content-Security-Policy': "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'" } })
  if (path.startsWith('/v1/admin/')) return admin(req, env, store, path)
  return json({ error: 'not found' }, 404)
}

export default {
  async fetch(req, env, ctx) {
    try { return await handle(req, env, ctx) } catch (e) {
      console.error('license-server', e?.stack || e)
      return json({ error: 'server error' }, 500, CORS)
    }
  },
}

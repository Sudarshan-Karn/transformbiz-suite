// TransformBiz server for a buyer's own Google Cloud.
//
// deploy.sh puts this on Cloud Run in the buyer's project, behind Identity-Aware Proxy, so only
// people with an account in the buyer's Google Workspace reach it. It serves the built app from
// ./public and keeps every record in BigQuery in the same project:
//
//   table `records`: one row per change (seq, entity, id, data, deleted, at, by). Nothing is updated
//   in place, so every edit and deletion is kept with who made it and when. The latest row per
//   (entity, id) is the current record.
//
// One instance runs at a time (deploy.sh sets max-instances 1). It loads the records once when it
// starts, answers reads from memory and writes each change to BigQuery before confirming it, which
// keeps BigQuery use, and so the buyer's bill, close to nothing.
//
// No packages: Node 20+ only.
//
// Settings (environment, set by deploy.sh):
//   TB_PROJECT            the buyer's project id
//   TB_DATASET            BigQuery data set (default transformbiz)
//   TB_BQ_LOCATION        data set location (default asia-south1)
//   TB_ADMIN_EMAIL        the person who ran deploy.sh: only they can finish first-run setup
//   IAP_AUDIENCE          /projects/<number>/locations/<region>/services/<service>
//   TB_URL                the service's https address (its host name is what the license is tied to)
// For trying it on your own computer only (ignored on Cloud Run): TB_STORE=memory TB_DEV_EMAIL=you@x.in

import { createServer } from 'node:http'
import { readFileSync, existsSync, statSync, createReadStream } from 'node:fs'
import { join, normalize, extname, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { webcrypto as crypto } from 'node:crypto'

const HERE = dirname(fileURLToPath(import.meta.url))
const PUBLIC = join(HERE, 'public')
const CFG = JSON.parse(readFileSync(join(HERE, 'tb-config.json'), 'utf8'))
const env = process.env
const ON_CLOUD_RUN = !!env.K_SERVICE
const DEV_EMAIL = !ON_CLOUD_RUN ? (env.TB_DEV_EMAIL || '').toLowerCase() : ''
const PROJECT = env.TB_PROJECT || env.GOOGLE_CLOUD_PROJECT || ''
const DATASET = env.TB_DATASET || 'transformbiz'
const LOCATION = env.TB_BQ_LOCATION || 'asia-south1'
const ADMIN = (env.TB_ADMIN_EMAIL || DEV_EMAIL).toLowerCase()
const IAP_AUD = env.IAP_AUDIENCE || ''
const DOMAIN = normDomain(env.TB_URL ? new URL(env.TB_URL).hostname : 'localhost')

const DAY = 86400e3
const RENEW_AFTER = 12 * 3600e3
const SYSTEM = '_system' // setup state and the license: never sent to the browser or written by it
const APP_OF_KEY = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/

function normDomain(h) { return String(h || '').trim().toLowerCase().replace(/\.$/, '').replace(/^www\./, '') }
const log = (...a) => console.log(JSON.stringify({ severity: 'INFO', message: a.join(' ') }))
const warn = (...a) => console.error(JSON.stringify({ severity: 'WARNING', message: a.join(' ') }))

// ---------------------------------------------------------------------------------------------
// BigQuery (REST, with the Cloud Run service account's token from the metadata server)

let token = { v: '', exp: 0 }
async function accessToken() {
  if (token.v && token.exp > Date.now() + 60e3) return token.v
  const r = await fetch('http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token', { headers: { 'Metadata-Flavor': 'Google' } })
  if (!r.ok) throw new Error(`metadata token ${r.status}`)
  const j = await r.json()
  token = { v: j.access_token, exp: Date.now() + j.expires_in * 1000 }
  return token.v
}
async function bq(method, path, body) {
  const r = await fetch(`https://bigquery.googleapis.com/bigquery/v2/projects/${PROJECT}${path}`, {
    method, headers: { Authorization: `Bearer ${await accessToken()}`, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined,
  })
  const j = await r.json().catch(() => ({}))
  if (!r.ok) { const e = new Error(`BigQuery ${r.status}: ${j?.error?.message || ''}`); e.status = r.status; throw e }
  return j
}

/** Activity entries kept in the app; older ones stay in BigQuery and the Owner can download them all. */
const ACTIVITY_KEEP = 150
const TABLE = `\`${PROJECT}.${DATASET}.records\``
const SCHEMA = [
  { name: 'seq', type: 'INT64', mode: 'REQUIRED' }, { name: 'entity', type: 'STRING', mode: 'REQUIRED' }, { name: 'id', type: 'STRING', mode: 'REQUIRED' },
  { name: 'data', type: 'STRING' }, { name: 'deleted', type: 'BOOL' }, { name: 'at', type: 'TIMESTAMP' }, { name: 'by', type: 'STRING' },
]

const bigQueryStore = {
  async ensure() {
    try { await bq('GET', `/datasets/${DATASET}/tables/records`) } catch (e) {
      if (e.status !== 404) throw e
      await bq('POST', `/datasets/${DATASET}/tables`, { tableReference: { projectId: PROJECT, datasetId: DATASET, tableId: 'records' }, schema: { fields: SCHEMA }, clustering: { fields: ['entity', 'id'] }, description: 'TransformBiz records: one row per change. The latest row per entity and id is the current record.' })
      log('created table records')
    }
  },
  async query(q, each) {
    let res = await bq('POST', '/queries', { query: q, useLegacySql: false, location: LOCATION, timeoutMs: 30000, maxResults: 20000 })
    const job = res.jobReference.jobId
    for (;;) {
      if (res.jobComplete) for (const r of res.rows || []) each(r.f.map((x) => x.v))
      if (res.jobComplete && !res.pageToken) break
      const qs = new URLSearchParams({ location: LOCATION, maxResults: '20000', timeoutMs: '30000', ...(res.pageToken ? { pageToken: res.pageToken } : {}) })
      res = await bq('GET', `/queries/${job}?${qs}`)
    }
  },
  /** The current version of every record, plus only the newest activity entries: the full history stays in BigQuery. */
  async loadLatest() {
    const q = `(SELECT entity, id, data, deleted, seq, \`by\` FROM ${TABLE} WHERE entity != '_activity' QUALIFY ROW_NUMBER() OVER (PARTITION BY entity, id ORDER BY seq DESC) = 1)
      UNION ALL (SELECT entity, id, data, deleted, seq, \`by\` FROM ${TABLE} WHERE entity = '_activity' ORDER BY seq DESC LIMIT ${ACTIVITY_KEEP})`
    const out = []
    await this.query(q, ([e, id, data, del, seq, by]) => out.push({ e, id, data, deleted: del === 'true', seq: Number(seq), by: by || '' }))
    return out
  },
  /** Every activity entry ever written, newest first. */
  async activityHistory() {
    const out = []
    await this.query(`SELECT data FROM ${TABLE} WHERE entity = '_activity' AND NOT IFNULL(deleted, FALSE) ORDER BY seq DESC`, ([data]) => { try { out.push(JSON.parse(data)) } catch { /* skip a damaged row */ } })
    return out
  },
  async append(rows) {
    const res = await bq('POST', `/datasets/${DATASET}/tables/records/insertAll`, { rows: rows.map((r) => ({ insertId: `${r.entity}:${r.id}:${r.seq}`, json: r })) })
    if (res.insertErrors?.length) throw new Error(`BigQuery refused ${res.insertErrors.length} rows: ${JSON.stringify(res.insertErrors[0]).slice(0, 300)}`)
  },
}

/** For trying the server on your own computer: records live in memory until it stops. */
const memoryStore = { rows: [], async ensure() {}, async activityHistory() { return this.rows.filter((r) => r.entity === '_activity' && !r.deleted).sort((a, b) => b.seq - a.seq).map((r) => JSON.parse(r.data)) }, async loadLatest() { const m = new Map(); for (const r of this.rows) m.set(`${r.entity}\u0000${r.id}`, { e: r.entity, id: r.id, data: r.data, deleted: r.deleted, seq: r.seq, by: r.by }); return [...m.values()] }, async append(rows) { this.rows.push(...rows) } }

const store = !ON_CLOUD_RUN && env.TB_STORE === 'memory' ? memoryStore : bigQueryStore

// ---------------------------------------------------------------------------------------------
// Records in memory

const state = new Map() // entity -> Map(id -> { row, seq })
let changeLog = []      // [{ seq, e, id, row }] most recent changes, for teammates' polls
let logStart = 0
let lastSeq = 0
let loaded = null
const MAX_LOG = 20000

const nextSeq = () => (lastSeq = Math.max(lastSeq + 1, Date.now() * 1000))
const get = (e, id) => state.get(e)?.get(id)?.row
const list = (e) => [...(state.get(e)?.values() ?? [])].map((x) => x.row)

const gone = new Map() // `${entity}\u0000${id}` -> { seq, by } for records deleted since the server started
function apply(e, id, row, seq, by = '') {
  let m = state.get(e); if (!m) state.set(e, (m = new Map()))
  if (row) { m.set(id, { row, seq, by }); gone.delete(`${e}\u0000${id}`) } else { m.delete(id); gone.set(`${e}\u0000${id}`, { seq, by }) }
  if (e === '_activity' && m.size > ACTIVITY_KEEP * 2) for (const k of [...m.keys()].slice(0, m.size - ACTIVITY_KEEP)) m.delete(k)
}

function load() {
  return (loaded ??= (async () => {
    await store.ensure()
    const rows = await store.loadLatest()
    for (const r of rows) {
      lastSeq = Math.max(lastSeq, r.seq)
      if (!r.deleted && r.data) { try { apply(r.e, r.id, JSON.parse(r.data), r.seq, r.by) } catch { warn('unreadable record', r.e, r.id) } }
    }
    logStart = lastSeq
    log(`loaded ${rows.length} records`)
  })().catch((e) => { loaded = null; throw e }))
}

let queue = Promise.resolve()
/** Writes changes to BigQuery first, then to memory, one batch at a time so seq stays in order. */
function commit(changes, by) {
  const run = queue.then(async () => {
    const at = new Date().toISOString()
    const rows = changes.map((c) => ({ seq: nextSeq(), entity: c.e, id: c.id, data: c.row ? JSON.stringify(c.row) : null, deleted: !c.row, at, by }))
    await store.append(rows)
    rows.forEach((r, i) => {
      apply(r.entity, r.id, changes[i].row, r.seq, by)
      if (r.entity !== SYSTEM) changeLog.push({ seq: r.seq, e: r.entity, id: r.id, row: changes[i].row, by })
    })
    if (changeLog.length > MAX_LOG) { const cut = changeLog.length - MAX_LOG; logStart = changeLog[cut - 1].seq; changeLog = changeLog.slice(cut) }
    return lastSeq
  })
  queue = run.catch(() => {})
  return run
}

// ---------------------------------------------------------------------------------------------
// License: checked with TransformBiz's key server, which answers a note signed with its private key.
// The public key ships in tb-config.json, so a fake server can't unlock a copy. A valid note keeps the
// copy running for 7 days without the server, and is renewed every 12 hours of use.

const b64u = (s) => Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64')
let licKey = null
async function verifyNote(note) {
  try {
    const { p, sig } = note ?? {}
    if (typeof p !== 'string' || typeof sig !== 'string' || p.length > 4000) return null
    licKey ??= await crypto.subtle.importKey('jwk', CFG.publicKey, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify'])
    if (!(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, licKey, b64u(sig), new TextEncoder().encode(p)))) return null
    const pl = JSON.parse(b64u(p).toString('utf8'))
    return pl && pl.v === 1 && typeof pl.s === 'string' && typeof pl.exp === 'number' ? pl : null
  } catch { return null }
}

async function askKeyServer(key, app) {
  const r = await fetch(`${String(CFG.server).replace(/\/$/, '')}/v1/check`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(15000),
    body: JSON.stringify({ key, domain: DOMAIN, app, mark: CFG.mark, build: CFG.build || '' }),
  })
  if (!r.ok) throw new Error(`key server ${r.status}`)
  const note = await r.json()
  const pl = await verifyNote(note)
  if (!pl || pl.k !== key || pl.d !== DOMAIN || pl.a !== app) return { note: null, pl: { s: 'bad_signature' } }
  return { note, pl }
}

const licenseRow = () => get(SYSTEM, 'license')
const allApps = () => [CFG.app, ...(CFG.apps || []).filter((a) => a !== CFG.app)]

/** Asks the key server about the main app and every module app in this copy. Throws if unreachable. */
async function renewLicense(key, by) {
  const notes = {}
  let main = null
  for (const app of allApps()) {
    const { note, pl } = await askKeyServer(key, app)
    if (app === CFG.app) main = pl
    if (note) notes[app] = note
  }
  if (main?.s === 'bad_signature' && !Object.keys(notes).length) return { s: 'locked', reason: 'bad_signature' }
  await commit([{ e: SYSTEM, id: 'license', row: { key, notes, checkedAt: Date.now() } }], by)
  return view()
}

let renewing = null
function renewSoon() {
  const lic = licenseRow(); if (!lic?.key || renewing) return
  if (Date.now() - (lic.checkedAt || 0) < RENEW_AFTER) return
  renewing = renewLicense(lic.key, 'license-check').catch((e) => warn('license renew failed:', e.message)).finally(() => { renewing = null })
}

const noteCache = new Map()
async function readNote(note) { if (!note) return null; const k = note.sig; if (!noteCache.has(k)) noteCache.set(k, await verifyNote(note)); return noteCache.get(k) }

/** Where the license stands now, and which apps it covers, from the saved notes. */
async function view() {
  const lic = licenseRow()
  if (!lic?.key) return { s: 'not_activated', apps: [] }
  const now = Date.now()
  const usable = async (app) => { const pl = await readNote(lic.notes?.[app]); return pl && pl.k === lic.key && pl.d === DOMAIN && pl.a === app ? pl : null }
  const main = await usable(CFG.app)
  if (!main) return { s: 'locked', reason: 'invalid', apps: [] }
  if (main.s !== 'ok') return { s: 'locked', reason: main.s, message: main.m, apps: [] }
  if (main.exp * 1000 < now) return { s: 'offline', apps: [] }
  const apps = []
  for (const a of allApps()) { const pl = await usable(a); if (pl?.s === 'ok' && pl.exp * 1000 > now) apps.push(a) }
  return { s: 'ok', until: main.exp * 1000, apps }
}

// ---------------------------------------------------------------------------------------------
// Who is signed in: Identity-Aware Proxy's signed header, checked against Google's public keys.

let iapKeys = { at: 0, keys: new Map() }
async function iapKey(kid) {
  if (!iapKeys.keys.has(kid) || Date.now() - iapKeys.at > 3600e3) {
    const r = await fetch('https://www.gstatic.com/iap/verify/public_key-jwk')
    const { keys } = await r.json()
    const m = new Map()
    for (const k of keys) m.set(k.kid, await crypto.subtle.importKey('jwk', k, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']))
    iapKeys = { at: Date.now(), keys: m }
  }
  return iapKeys.keys.get(kid)
}
async function whoIs(req) {
  if (DEV_EMAIL) return String(req.headers['x-tb-dev-email'] || DEV_EMAIL).toLowerCase() // own computer only, never on Cloud Run
  const jwt = req.headers['x-goog-iap-jwt-assertion']
  if (typeof jwt !== 'string' || !IAP_AUD) return null
  const [h, p, s] = jwt.split('.')
  try {
    const head = JSON.parse(b64u(h).toString('utf8'))
    if (head.alg !== 'ES256') return null
    const key = await iapKey(head.kid); if (!key) return null
    if (!(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, b64u(s), new TextEncoder().encode(`${h}.${p}`)))) return null
    const pl = JSON.parse(b64u(p).toString('utf8'))
    const now = Date.now() / 1000
    if (pl.iss !== 'https://cloud.google.com/iap' || pl.aud !== IAP_AUD || !(pl.exp > now - 30) || !(pl.iat < now + 30)) return null
    return String(pl.email || '').toLowerCase() || null
  } catch { return null }
}

// ---------------------------------------------------------------------------------------------
// Payroll privacy. Owners and Managers see everyone's pay. Staff get only their own payslips, advances,
// claims, tax declaration and exit papers, and nobody else's salary or bank details, straight from the
// server: hiding them on screen is not enough, because the browser holds whatever the server sends.

/** Registers that belong to one employee: Staff see and change only their own rows (claims and tax declarations), never the rest. */
const OWN_ROWS = { payroll: 'employee', loans: 'employee', exits: 'employee', revisions: 'employee', taxdecl: 'employee', claims: 'employee' }
const STAFF_MAY_WRITE_OWN = new Set(['taxdecl', 'claims'])
/** Registers Staff and Viewers never receive. */
const PAY_ONLY = new Set(['statutory'])
/** Fields on an employee that only the person themselves, Owners and Managers see. */
const EMP_PRIVATE = ['salary', 'bankName', 'bankAccount', 'ifsc', 'pan', 'uan', 'esiNo']
const seesAllPay = (me) => me.role === 'owner' || me.role === 'manager'
/** The employee record of the person signed in: same email, or failing that the same name. */
function employeeOf(me) {
  const em = list('employees'), mail = String(me.email || '').trim().toLowerCase()
  return (em.find((x) => mail && String(x.email || '').trim().toLowerCase() === mail) ?? em.find((x) => x.name && x.name === me.name))?.id ?? null
}
/** What this person may see of one record: the record, a copy without pay details, or nothing. */
function visibleTo(me, empId, e, row) {
  if (!row || seesAllPay(me)) return row
  if (PAY_ONLY.has(e)) return null
  if (OWN_ROWS[e]) return me.role === 'staff' && empId && row[OWN_ROWS[e]] === empId ? row : null
  if (e === 'employees' && row.id !== empId) { const out = { ...row }; for (const k of EMP_PRIVATE) delete out[k]; return out }
  return row
}

const member = (email) => list('_users').find((u) => u.active !== false && String(u.email || '').trim().toLowerCase() === email)

// ---------------------------------------------------------------------------------------------
// HTTP

const send = (res, status, body, headers = {}) => {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers })
  res.end(JSON.stringify(body))
}
async function readJson(req, max = 6e6) {
  let size = 0; const parts = []
  for await (const c of req) { size += c.length; if (size > max) throw Object.assign(new Error('Request too large'), { status: 413 }); parts.push(c) }
  try { return JSON.parse(Buffer.concat(parts).toString('utf8') || '{}') } catch { throw Object.assign(new Error('Not JSON'), { status: 400 }) }
}

async function session(email) {
  const v = await view()
  if (v.s === 'ok') renewSoon()
  return {
    email, admin: email === ADMIN, setupDone: !!get(SYSTEM, 'setup'), domain: DOMAIN, buyer: CFG.buyer || '',
    license: v.s === 'ok' ? { s: 'ok', until: v.until } : v.s === 'locked' ? { s: 'locked', reason: v.reason, message: v.message } : { s: v.s },
    apps: v.apps,
  }
}

const KEY_RE = /^TB-[0-9A-HJKMNP-TV-Z]{5}(-[0-9A-HJKMNP-TV-Z]{5}){3}$/
const clean = (v, n) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, n) : '')

async function handleApi(req, res, path, email) {
  await load()
  if (path === '/api/session' && req.method === 'GET') return send(res, 200, await session(email))

  if (path === '/api/setup' && req.method === 'POST') {
    if (email !== ADMIN) return send(res, 403, { error: 'Only the person who installed TransformBiz can finish setup.' })
    if (get(SYSTEM, 'setup')) return send(res, 409, { error: 'Setup is already finished.' })
    const b = await readJson(req, 2e4)
    const key = clean(b.key, 40).toUpperCase()
    if (!KEY_RE.test(key)) return send(res, 400, { error: 'That doesn’t look like a license key. It looks like TB- followed by four groups of five letters and numbers.' })
    let v
    try { v = await renewLicense(key, email) } catch (e) {
      warn('activation: key server unreachable', e.message)
      return send(res, 502, { error: 'Couldn’t reach the TransformBiz license server. Check the internet connection and try again in a minute.' })
    }
    if (v.s !== 'ok') {
      const why = { invalid: 'This license key is not recognised.', revoked: 'This license key has been switched off.', wrong_domain: 'This license key is already in use on another web address. Contact TransformBiz to move it.', app_not_licensed: 'This license key is for a different app.', bad_signature: 'The license server’s answer could not be verified.' }
      return send(res, 400, { error: why[v.reason] || why.invalid })
    }
    const c = b.company || {}
    const company = Object.fromEntries(['name', 'address', 'gstin', 'state', 'email', 'phone'].map((k) => [k, clean(c[k], k === 'address' ? 300 : 120)]))
    const name = clean(b.adminName, 80) || email
    const owner = member(email) ?? { id: 'u-owner', name, email, role: 'owner', title: 'Owner', active: true }
    await commit([
      { e: '_users', id: owner.id, row: { ...owner, name, role: 'owner', active: true } },
      { e: '_settings', id: 'company', row: { id: 'company', value: company } },
      { e: '_activity', id: `a-setup-${Date.now().toString(36)}`, row: { id: `a-setup-${Date.now().toString(36)}`, at: new Date().toISOString(), user: name, action: 'created', entity: 'Setup', label: 'License activated' } },
      { e: SYSTEM, id: 'setup', row: { done: true, at: new Date().toISOString(), by: email } },
    ], email)
    log(`setup finished by ${email}`)
    return send(res, 200, await session(email))
  }

  if (path === '/api/license/check' && req.method === 'POST') {
    const lic = licenseRow()
    if (!lic?.key) return send(res, 409, { error: 'The license has not been activated.' })
    if (!member(email) && email !== ADMIN) return send(res, 403, { error: 'You are not on the team list.' })
    try { await renewLicense(lic.key, email) } catch { /* unreachable: the saved note decides */ }
    return send(res, 200, await session(email))
  }

  // Everything below needs a finished setup, a valid license and a place on the team.
  if (!get(SYSTEM, 'setup')) return send(res, 409, { error: 'Setup is not finished.', code: 'setup' })
  const v = await view()
  if (v.s !== 'ok') return send(res, 403, { error: 'This copy’s license is not valid.', code: 'license' })
  renewSoon()
  const me = member(email)
  if (!me) return send(res, 403, { error: `${email} is not on the team list. Ask your Owner to add you.`, code: 'team' })

  const empId = seesAllPay(me) ? null : employeeOf(me)

  if (path === '/api/snapshot' && req.method === 'GET') {
    const data = {}, revs = {}
    for (const [e, m] of state) {
      if (e === SYSTEM) continue
      const rows = []; revs[e] = {}
      for (const [id, x] of m) { const v = visibleTo(me, empId, e, x.row); if (v) { rows.push(v); revs[e][id] = x.seq } }
      data[e] = rows
    }
    if (data._activity) data._activity = data._activity.sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, ACTIVITY_KEEP)
    return send(res, 200, { seq: lastSeq, data, revs })
  }

  if (path === '/api/activity/export' && req.method === 'GET') {
    if (me.role !== 'owner') return send(res, 403, { error: 'Only an Owner can download the full activity history.' })
    const rows = await store.activityHistory()
    const esc = (v) => { const s = String(v ?? ''); return /[",\n\r]/.test(s) || /^[=+\-@]/.test(s) ? `"${(/^[=+\-@]/.test(s) ? "'" : '') + s.replace(/"/g, '""')}"` : s }
    const csv = ['When,Who,Did,What,Record', ...rows.map((a) => [a.at, a.user, a.action, a.entity, a.label].map(esc).join(','))].join('\r\n')
    res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="transformbiz-activity-${new Date().toISOString().slice(0, 10)}.csv"`, 'Cache-Control': 'no-store' })
    return res.end('\ufeff' + csv)
  }

  if (path === '/api/changes' && req.method === 'GET') {
    const since = Number(new URL(req.url, 'http://x').searchParams.get('since')) || 0
    if (since < logStart) return send(res, 200, { seq: lastSeq, reset: true, changes: [] })
    const out = []
    for (const c of changeLog) {
      if (c.seq <= since) continue
      if (!c.row) { if (seesAllPay(me) || (!PAY_ONLY.has(c.e) && !OWN_ROWS[c.e])) out.push({ seq: c.seq, e: c.e, id: c.id, row: null }); }
      else { const v = visibleTo(me, empId, c.e, c.row); if (v) out.push({ seq: c.seq, e: c.e, id: c.id, row: v }) }
      if (out.length >= 5000) break
    }
    return send(res, 200, { seq: lastSeq, changes: out })
  }

  if (path === '/api/write' && req.method === 'POST') {
    if (me.role === 'viewer') return send(res, 403, { error: 'Viewers can’t change records.' })
    const b = await readJson(req)
    const changes = Array.isArray(b.changes) ? b.changes : []
    if (!changes.length) return send(res, 200, { seq: lastSeq })
    if (changes.length > 500) return send(res, 413, { error: 'Send at most 500 changes at a time.' })
    for (const c of changes) {
      if (!c || typeof c.e !== 'string' || !APP_OF_KEY.test(c.e) || c.e === SYSTEM) return send(res, 400, { error: 'Unknown register.' })
      if (typeof c.id !== 'string' || !c.id || c.id.length > 200) return send(res, 400, { error: 'Bad record id.' })
      if (c.row !== null && (typeof c.row !== 'object' || Array.isArray(c.row))) return send(res, 400, { error: 'Bad record.' })
      if (c.row && String(c.row.id ?? c.id) !== c.id) return send(res, 400, { error: 'Record id does not match.' })
      if (c.row && JSON.stringify(c.row).length > 3e5) return send(res, 413, { error: 'A record is too large.' })
      if ((c.e === '_users' || (c.e === '_settings' && c.id === 'company')) && me.role !== 'owner') return send(res, 403, { error: 'Only the Owner can change the team and the company profile.' })
      if (!seesAllPay(me)) {
        const cur = get(c.e, c.id), key = OWN_ROWS[c.e]
        if (PAY_ONLY.has(c.e) || (key && !STAFF_MAY_WRITE_OWN.has(c.e))) return send(res, 403, { error: 'Only an Owner or Manager can change payroll records.' })
        if (key && (!empId || (c.row && c.row[key] !== empId) || (cur && cur[key] !== empId))) return send(res, 403, { error: 'You can only change your own claims and tax declaration.' })
        if (c.e === 'employees') {
          if (!c.row) return send(res, 403, { error: 'Only an Owner can remove an employee.' })
          // pay details always stay as the Owner or Manager last saved them
          const row = { ...c.row }; for (const k of EMP_PRIVATE) { if (cur && k in cur) row[k] = cur[k]; else delete row[k] }
          c.row = row
        }
      }
    }
    // Someone else changed a record since this person last loaded it: say so instead of the later save silently winning.
    const conflicts = []
    for (const c of changes) {
      if (typeof c.base !== 'number' || c.e === '_activity') continue
      const cur = state.get(c.e)?.get(c.id) ?? gone.get(`${c.e}\u0000${c.id}`)
      if (cur && cur.seq > c.base && cur.by && cur.by !== email) conflicts.push({ e: c.e, id: c.id, row: visibleTo(me, empId, c.e, state.get(c.e)?.get(c.id)?.row ?? null), seq: cur.seq, by: member(cur.by)?.name || cur.by })
    }
    if (conflicts.length) return send(res, 409, { error: `${conflicts[0].by} changed this record while you were editing it. Their version is on screen; make your change again if it is still needed.`, code: 'conflict', conflicts })
    // The team must always keep an active Owner.
    const team = new Map(list('_users').map((u) => [u.id, u]))
    for (const c of changes) if (c.e === '_users') { if (c.row) team.set(c.id, c.row); else team.delete(c.id) }
    if (changes.some((c) => c.e === '_users') && ![...team.values()].some((u) => u.role === 'owner' && u.active !== false && u.email)) return send(res, 400, { error: 'The team needs at least one active Owner.' })
    try { return send(res, 200, { seq: await commit(changes.map((c) => ({ e: c.e, id: c.id, row: c.row })), email) }) } catch (e) {
      warn('write failed:', e.message)
      return send(res, 503, { error: 'Couldn’t save to BigQuery just now. Your change is kept on screen and will be retried.' })
    }
  }
  return send(res, 404, { error: 'Not found' })
}

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.woff': 'font/woff', '.txt': 'text/plain; charset=utf-8', '.jpg': 'image/jpeg', '.webp': 'image/webp' }
const SECURITY = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', 'X-Frame-Options': 'DENY' }

function serveStatic(req, res, path) {
  let file = normalize(join(PUBLIC, decodeURIComponent(path)))
  if (!file.startsWith(PUBLIC)) { res.writeHead(400); return res.end() }
  if (!existsSync(file) || statSync(file).isDirectory()) {
    if (extname(path)) { res.writeHead(404, SECURITY); return res.end('Not found') }
    file = join(PUBLIC, 'index.html') // the app's own pages
  }
  const immutable = file.includes(`${PUBLIC}/assets/`)
  res.writeHead(200, { 'Content-Type': TYPES[extname(file)] || 'application/octet-stream', 'Cache-Control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache', ...SECURITY })
  createReadStream(file).pipe(res)
}

const server = createServer(async (req, res) => {
  const path = new URL(req.url, 'http://x').pathname
  try {
    if (path === '/healthz') return send(res, 200, { ok: true })
    const email = await whoIs(req)
    if (!email) return send(res, 401, { error: 'Sign in with your Google Workspace account.' })
    if (path.startsWith('/api/')) {
      if (req.method === 'POST' && !String(req.headers['content-type'] || '').startsWith('application/json')) return send(res, 415, { error: 'JSON only' })
      return await handleApi(req, res, path, email)
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); return res.end() }
    return serveStatic(req, res, path)
  } catch (e) {
    warn('request failed', path, e?.stack || e)
    if (!res.headersSent) send(res, e.status || 500, { error: e.status ? e.message : 'Something went wrong on the server. Try again.' })
  }
})

if (ON_CLOUD_RUN && (!PROJECT || !IAP_AUD || !ADMIN || !env.TB_URL)) warn('missing settings: TB_PROJECT, IAP_AUDIENCE, TB_ADMIN_EMAIL and TB_URL are all needed; run deploy.sh again')
server.listen(Number(env.PORT) || 8080, () => { log(`TransformBiz ${CFG.app} listening`); load().catch((e) => warn('first load failed:', e.message)) })

export { server, memoryStore, verifyNote, whoIs }

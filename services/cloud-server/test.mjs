// Tries the server end to end on your own computer, with records in memory and a stand-in key server.
//   node services/cloud-server/test.mjs
import { createServer } from 'node:http'
import { spawn } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, copyFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'

const here = dirname(fileURLToPath(import.meta.url))
const enc = new TextEncoder()
const b64u = (b) => Buffer.from(b).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])
const publicKey = await crypto.subtle.exportKey('jwk', pair.publicKey)
const KEY = 'TB-7K3QM-X2P9D-H4WNA-8RTEC'
const LICENSED = ['crm-360', 'inventory', 'kpi-tracker']
let keyServerUp = true, revoked = false
const ks = createServer(async (req, res) => {
  let body = ''; for await (const c of req) body += c
  if (!keyServerUp) { res.writeHead(503); return res.end() }
  const b = JSON.parse(body)
  const s = b.key !== KEY ? 'invalid' : revoked ? 'revoked' : !LICENSED.includes(b.app) ? 'app_not_licensed' : 'ok'
  const now = Math.floor(Date.now() / 1000)
  const p = b64u(enc.encode(JSON.stringify({ v: 1, s, k: b.key, d: b.domain, a: b.app, iat: now, exp: now + 7 * 86400 })))
  const sig = b64u(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, pair.privateKey, enc.encode(p)))
  res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ p, sig }))
}).listen(0)
await new Promise((r) => ks.once('listening', r))

const dir = mkdtempSync(join(tmpdir(), 'tb-cloud-test-'))
copyFileSync(join(here, 'server.mjs'), join(dir, 'server.mjs'))
mkdirSync(join(dir, 'public'))
writeFileSync(join(dir, 'public/index.html'), '<!doctype html><title>app</title>')
writeFileSync(join(dir, 'tb-config.json'), JSON.stringify({ app: 'crm-360', apps: ['crm-360', 'inventory', 'kpi-tracker', 'delegation'], mark: '7K3QMX2P', server: `http://127.0.0.1:${ks.address().port}`, publicKey }))
const PORT = 18000 + Math.floor(Math.random() * 1000)
const child = spawn(process.execPath, ['server.mjs'], { cwd: dir, env: { ...process.env, K_SERVICE: '', PORT: String(PORT), TB_STORE: 'memory', TB_DEV_EMAIL: 'owner@acme.in', TB_URL: 'https://transformbiz-123.asia-south1.run.app' }, stdio: ['ignore', 'ignore', 'inherit'] })
await new Promise((r) => setTimeout(r, 600))

const call = async (path, { as = 'owner@acme.in', body } = {}) => {
  const r = await fetch(`http://127.0.0.1:${PORT}${path}`, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', 'x-tb-dev-email': as }, body: body ? JSON.stringify(body) : undefined })
  const text = await r.text(); let json = null; try { json = JSON.parse(text) } catch { /* not JSON */ }
  return { status: r.status, body: json, text }
}
try {
  let r = await call('/api/session')
  assert.equal(r.body.setupDone, false); assert.equal(r.body.admin, true); assert.equal(r.body.license.s, 'not_activated')
  r = await call('/api/snapshot'); assert.equal(r.status, 409, 'no data before setup')
  r = await call('/api/setup', { as: 'someone@acme.in', body: { key: KEY } }); assert.equal(r.status, 403, 'only the installer finishes setup')
  r = await call('/api/setup', { body: { key: 'TB-00000-00000-00000-00000', company: {}, adminName: 'Asha' } }); assert.equal(r.status, 400, 'wrong key refused')
  keyServerUp = false
  r = await call('/api/setup', { body: { key: KEY, company: { name: 'Acme' }, adminName: 'Asha' } }); assert.equal(r.status, 502, 'key server down')
  keyServerUp = true
  r = await call('/api/setup', { body: { key: KEY, company: { name: 'Acme Tools', state: '27' }, adminName: 'Asha Rao' } })
  assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.body.setupDone, true); assert.equal(r.body.license.s, 'ok')
  assert.deepEqual(r.body.apps.sort(), ['crm-360', 'inventory', 'kpi-tracker'], 'delegation not licensed, so not shown')
  r = await call('/api/setup', { body: { key: KEY, company: {}, adminName: 'x' } }); assert.equal(r.status, 409, 'setup only once')
  r = await call('/api/snapshot'); assert.equal(r.status, 200)
  assert.equal(r.body.data._users[0].email, 'owner@acme.in'); assert.equal(r.body.data._settings[0].value.name, 'Acme Tools'); assert.ok(!r.body.data._system, 'license never sent')
  const seq0 = r.body.seq
  r = await call('/api/snapshot', { as: 'stranger@acme.in' }); assert.equal(r.status, 403, 'not on the team')
  r = await call('/api/write', { body: { changes: [{ e: '_users', id: 'u-2', row: { id: 'u-2', name: 'Ravi', email: 'ravi@acme.in', role: 'staff', active: true } }, { e: 'customers', id: 'c-1', row: { id: 'c-1', name: 'Bharat Steels' } }] } })
  assert.equal(r.status, 200)
  r = await call('/api/changes?since=' + seq0, { as: 'ravi@acme.in' }); assert.equal(r.status, 200); assert.equal(r.body.changes.length, 2, 'teammate sees the changes')
  const seq1 = r.body.seq
  r = await call('/api/write', { as: 'ravi@acme.in', body: { changes: [{ e: 'customers', id: 'c-1', row: { id: 'c-1', name: 'Bharat Steels Pvt Ltd' } }] } }); assert.equal(r.status, 200)
  r = await call('/api/write', { as: 'ravi@acme.in', body: { changes: [{ e: '_users', id: 'u-2', row: { id: 'u-2', name: 'Ravi', email: 'ravi@acme.in', role: 'owner', active: true } }] } }); assert.equal(r.status, 403, 'staff cannot make themselves Owner')
  r = await call('/api/write', { as: 'ravi@acme.in', body: { changes: [{ e: '_system', id: 'license', row: { id: 'license' } }] } }); assert.equal(r.status, 400, 'license not writable')
  r = await call('/api/write', { body: { changes: [{ e: '_users', id: 'u-owner', row: null }] } }); assert.equal(r.status, 400, 'keeps an Owner')
  r = await call('/api/changes?since=' + seq1); assert.equal(r.body.changes[0].row.name, 'Bharat Steels Pvt Ltd')
  r = await call('/api/write', { body: { changes: [{ e: 'customers', id: 'c-1', row: null }] } }); assert.equal(r.status, 200)
  r = await call('/api/snapshot'); assert.equal((r.body.data.customers || []).length, 0, 'deleted')
  { const acts = Array.from({ length: 200 }, (_, i) => ({ e: '_activity', id: `a-${i}`, row: { id: `a-${i}`, at: new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString(), user: 'Asha Rao', action: 'updated', entity: 'Customer', label: i === 5 ? '=HYPERLINK("x")' : `C-${i}` } }))
    r = await call('/api/write', { body: { changes: acts } }); assert.equal(r.status, 200)
    r = await call('/api/snapshot'); assert.equal(r.body.data._activity.length, 150, 'app keeps the newest 150 entries')
    r = await call('/api/activity/export', { as: 'ravi@acme.in' }); assert.equal(r.status, 403, 'only an Owner downloads history')
    r = await call('/api/activity/export'); assert.equal(r.status, 200); assert.ok(r.text.split('\r\n').length >= 202, 'full history in the download'); assert.ok(r.text.includes(`"'=HYPERLINK`), 'formulas made safe') }
  // payroll privacy: Ravi (staff) gets only his own pay, and nobody else's salary or bank details
  r = await call('/api/write', { body: { changes: [
    { e: 'employees', id: 'e-1', row: { id: 'e-1', name: 'Ravi', email: 'ravi@acme.in', salary: 30000, bankAccount: '111' } },
    { e: 'employees', id: 'e-2', row: { id: 'e-2', name: 'Meena', email: 'meena@acme.in', salary: 90000, bankAccount: '222' } },
    { e: 'payroll', id: 'p-1', row: { id: 'p-1', employee: 'e-1', net: 28000 } }, { e: 'payroll', id: 'p-2', row: { id: 'p-2', employee: 'e-2', net: 84000 } },
    { e: 'statutory', id: 's-1', row: { id: 's-1', type: 'PF', amount: 9000 } }, { e: 'claims', id: 'cl-2', row: { id: 'cl-2', employee: 'e-2', amount: 500 } },
  ] } }); assert.equal(r.status, 200)
  { const seqP = r.body.seq
    r = await call('/api/snapshot', { as: 'ravi@acme.in' }); const d = r.body.data
    assert.deepEqual(d.payroll.map((x) => x.id), ['p-1'], 'staff see only their own payslip')
    assert.equal(d.statutory.length, 0, 'staff get no statutory filings'); assert.equal((d.claims || []).length, 0, "staff don't get others' claims")
    const meena = d.employees.find((x) => x.id === 'e-2'), ravi = d.employees.find((x) => x.id === 'e-1')
    assert.equal(meena.salary, undefined, "no one else's salary"); assert.equal(meena.bankAccount, undefined); assert.equal(ravi.salary, 30000, 'own salary shown')
    r = await call('/api/snapshot'); assert.equal(r.body.data.payroll.length, 2, 'owner sees all')
    r = await call('/api/write', { as: 'ravi@acme.in', body: { changes: [{ e: 'payroll', id: 'p-1', row: { id: 'p-1', employee: 'e-1', net: 99999 } }] } }); assert.equal(r.status, 403, 'staff cannot change payslips')
    r = await call('/api/write', { as: 'ravi@acme.in', body: { changes: [{ e: 'claims', id: 'cl-3', row: { id: 'cl-3', employee: 'e-2', amount: 900 } }] } }); assert.equal(r.status, 403, 'no claims in someone else’s name')
    r = await call('/api/write', { as: 'ravi@acme.in', body: { changes: [{ e: 'claims', id: 'cl-1', row: { id: 'cl-1', employee: 'e-1', amount: 400 } }] } }); assert.equal(r.status, 200, 'own claim is fine')
    // an edit of Meena's record without her pay details keeps them
    r = await call('/api/write', { as: 'ravi@acme.in', body: { changes: [{ e: 'employees', id: 'e-2', row: { id: 'e-2', name: 'Meena S', email: 'meena@acme.in', salary: 1 } }] } }); assert.equal(r.status, 200)
    r = await call('/api/snapshot'); const m2 = r.body.data.employees.find((x) => x.id === 'e-2'); assert.equal(m2.name, 'Meena S'); assert.equal(m2.salary, 90000, 'salary kept'); assert.equal(m2.bankAccount, '222')
    r = await call('/api/changes?since=' + seqP, { as: 'ravi@acme.in' }); assert.ok(r.body.changes.every((c) => c.e !== 'payroll' && !(c.e === 'employees' && c.row?.salary === 90000)), 'the change feed hides it too')
  }
  // two people edit the same record: the later save is refused with the newer version, not silently applied
  { r = await call('/api/snapshot'); const base = r.body.revs.customers?.['c-9'] ?? 0
    r = await call('/api/write', { body: { changes: [{ e: 'customers', id: 'c-9', row: { id: 'c-9', name: 'Om Traders' }, base }] } }); assert.equal(r.status, 200)
    r = await call('/api/snapshot', { as: 'ravi@acme.in' }); const rev = r.body.revs.customers['c-9']
    r = await call('/api/write', { body: { changes: [{ e: 'customers', id: 'c-9', row: { id: 'c-9', name: 'Om Traders Pvt Ltd' }, base: rev }] } }); assert.equal(r.status, 200, 'own second edit is fine')
    r = await call('/api/write', { as: 'ravi@acme.in', body: { changes: [{ e: 'customers', id: 'c-9', row: { id: 'c-9', name: 'Om Trading Co' }, base: rev }] } })
    assert.equal(r.status, 409, 'stale save refused'); assert.equal(r.body.conflicts[0].row.name, 'Om Traders Pvt Ltd'); assert.equal(r.body.conflicts[0].by, 'Asha Rao')
  }
  r = await call('/assets/missing.js'); assert.equal(r.status, 404)
  const page = await fetch(`http://127.0.0.1:${PORT}/m/sales`, { headers: { 'x-tb-dev-email': 'ravi@acme.in' } }); assert.equal(page.status, 200); assert.match(await page.text(), /<title>app/)
  revoked = true
  r = await call('/api/license/check', { body: {} }); assert.equal(r.body.license.s, 'locked'); assert.equal(r.body.license.reason, 'revoked')
  r = await call('/api/snapshot'); assert.equal(r.status, 403, 'locked copy serves no records')
  console.log('cloud server: all checks passed')
} finally { child.kill(); ks.close(); rmSync(dir, { recursive: true, force: true }) }
